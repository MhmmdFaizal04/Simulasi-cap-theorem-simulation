// ================================================
// CLUSTER
// Mengelola sekumpulan node terdistribusi.
// Mensimulasikan:
//   - Replikasi data antar node
//   - Network partition (memutus koneksi antar node)
//   - Quorum read/write
//   - Leader election (simplified)
// ================================================
const DistributedNode = require('./Node');

const DEFAULT_NODES = [
  { id: 'node-1', region: 'jakarta'   },
  { id: 'node-2', region: 'singapore' },
  { id: 'node-3', region: 'tokyo'     },
  { id: 'node-4', region: 'sydney'    },
  { id: 'node-5', region: 'virginia'  },
];

class Cluster {
  constructor(nodeConfigs = DEFAULT_NODES) {
    this.nodes     = new Map();
    this.partitions = new Set(); // Set<"nodeA-nodeB"> — partitioned pairs
    this.leaderId  = null;
    this.opLog     = [];         // cluster-wide operation log
    this.stats     = { totalWrites: 0, totalReads: 0, partitionEvents: 0, healEvents: 0 };

    for (const cfg of nodeConfigs) {
      this.nodes.set(cfg.id, new DistributedNode(cfg.id, cfg.region));
    }
    this._electLeader();
  }

  // ── Node management ───────────────────────────
  getNode(id) { return this.nodes.get(id) || null; }

  getOnlineNodes()  { return [...this.nodes.values()].filter(n => n.isHealthy()); }
  getAllNodes()      { return [...this.nodes.values()]; }
  getQuorumSize()   { return Math.floor(this.nodes.size / 2) + 1; }

  // ── Leader election (simplest: first online node) ──
  _electLeader() {
    const online = this.getOnlineNodes();
    this.leaderId = online.length > 0 ? online[0].id : null;
  }

  _log(op, detail) {
    this.opLog.push({ op, ...detail, at: new Date().toISOString() });
    if (this.opLog.length > 100) this.opLog.shift();
  }

  // ── Partition management ──────────────────────
  _partitionKey(a, b) { return [a, b].sort().join('-'); }

  canCommunicate(nodeIdA, nodeIdB) {
    return !this.partitions.has(this._partitionKey(nodeIdA, nodeIdB));
  }

  // Partition a node from all others (island)
  partitionNode(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) throw new Error(`Node ${nodeId} not found`);
    for (const other of this.nodes.keys()) {
      if (other !== nodeId) this.partitions.add(this._partitionKey(nodeId, other));
    }
    node.setPartitioned();
    this.stats.partitionEvents++;
    this._log('PARTITION', { nodeId, isolated: true });
    this._electLeader();
    return { partitioned: nodeId, cannotCommunicateWith: [...this.nodes.keys()].filter(n => n !== nodeId) };
  }

  // Partition between two specific nodes
  partitionBetween(nodeIdA, nodeIdB) {
    const key = this._partitionKey(nodeIdA, nodeIdB);
    this.partitions.add(key);
    this.stats.partitionEvents++;
    this._log('PARTITION', { nodeIdA, nodeIdB });
    return { partitioned: [nodeIdA, nodeIdB] };
  }

  // Heal: restore connectivity for a node
  healNode(nodeId) {
    for (const other of this.nodes.keys()) {
      this.partitions.delete(this._partitionKey(nodeId, other));
    }
    const node = this.getNode(nodeId);
    if (node) node.setOnline();
    this.stats.healEvents++;
    this._log('HEAL', { nodeId });
    this._electLeader();
    return { healed: nodeId };
  }

  // Heal all partitions
  healAll() {
    this.partitions.clear();
    for (const node of this.nodes.values()) {
      if (node.status === 'partitioned') node.setOnline();
    }
    this.stats.healEvents++;
    this._log('HEAL_ALL', {});
    this._electLeader();
    return { message: 'All partitions healed' };
  }

  // ── Replication ───────────────────────────────
  /**
   * Replicate a write from sourceNode to all reachable nodes.
   * Returns { replicated: [...], skipped: [...] }
   */
  replicate(sourceNodeId, key, entry) {
    const replicated = [], skipped = [];
    for (const [id, node] of this.nodes) {
      if (id === sourceNodeId) continue;
      if (!node.isAvailable()) { skipped.push({ id, reason: 'offline' }); continue; }
      if (!this.canCommunicate(sourceNodeId, id)) { skipped.push({ id, reason: 'partitioned' }); continue; }
      const result = node.applyReplication(key, entry);
      if (result.applied) replicated.push({ id, region: node.region });
      else skipped.push({ id, reason: result.reason, conflict: result.conflict });
    }
    return { replicated, skipped };
  }

  // ── Quorum Write ──────────────────────────────
  /**
   * Write with quorum: needs ACK from majority of nodes.
   * CP behavior: reject if quorum not reachable.
   */
  quorumWrite(key, value, options = {}) {
    const t0      = Date.now();
    const quorum  = this.getQuorumSize();
    const leader  = this.getNode(this.leaderId);

    if (!leader || !leader.isHealthy()) {
      return { success: false, error: 'No leader available', quorumRequired: quorum };
    }

    // Find all reachable nodes from leader
    const reachable = this.getAllNodes().filter(n =>
      n.isAvailable() && (n.id === leader.id || this.canCommunicate(leader.id, n.id))
    );

    if (reachable.length < quorum) {
      this.stats.totalWrites++;
      this._log('QUORUM_WRITE_REJECT', { key, reachable: reachable.length, quorum });
      return {
        success:  false,
        error:    `Quorum not met: need ${quorum} nodes, only ${reachable.length} reachable`,
        quorumRequired: quorum,
        reachableNodes: reachable.map(n => n.id),
        behavior: 'CP — reject write to maintain consistency',
        latency:  `${Date.now() - t0}ms`,
      };
    }

    // Write to leader then replicate
    const entry = leader.write(key, value);
    const { replicated, skipped } = this.replicate(leader.id, key, entry);
    this.stats.totalWrites++;
    this._log('QUORUM_WRITE_OK', { key, value, ackedBy: [leader.id, ...replicated.map(r => r.id)] });

    return {
      success:        true,
      key, value,
      version:        entry.version,
      writtenTo:      leader.id,
      replicated:     replicated.map(r => r.id),
      skipped:        skipped.map(s => s.id),
      quorumRequired: quorum,
      quorumAchieved: 1 + replicated.length,
      latency:        `${Date.now() - t0}ms`,
    };
  }

  // ── AP Write (always accept) ──────────────────
  /**
   * Write to any available node regardless of quorum.
   * AP behavior: always accept, sync later.
   */
  apWrite(key, value, targetNodeId = null) {
    const t0   = Date.now();
    const node = targetNodeId
      ? this.getNode(targetNodeId)
      : this.getAllNodes().find(n => n.isAvailable());

    if (!node || !node.isAvailable()) {
      return { success: false, error: 'No available nodes' };
    }

    const entry = node.write(key, value);
    const { replicated, skipped } = this.replicate(node.id, key, entry);
    this.stats.totalWrites++;
    this._log('AP_WRITE', { key, value, nodeId: node.id });

    return {
      success:    true,
      key, value,
      version:    entry.version,
      writtenTo:  node.id,
      replicated: replicated.map(r => r.id),
      skipped:    skipped.map(s => ({ id: s.id, reason: s.reason })),
      behavior:   'AP — accepted immediately, eventual consistency',
      latency:    `${Date.now() - t0}ms`,
    };
  }

  // ── Read ──────────────────────────────────────
  readFromNode(key, nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return { error: `Node ${nodeId} not found` };
    if (!node.isAvailable()) return { error: `Node ${nodeId} is ${node.status}`, nodeStatus: node.status };
    this.stats.totalReads++;
    const result = node.read(key);
    return { nodeId, region: node.region, status: node.status, data: result, found: !!result };
  }

  readAll(key) {
    const t0      = Date.now();
    const results = [];
    for (const node of this.nodes.values()) {
      if (!node.isAvailable()) { results.push({ nodeId: node.id, region: node.region, status: node.status, data: null }); continue; }
      const data = node.read(key);
      results.push({ nodeId: node.id, region: node.region, status: node.status, data });
    }
    // Check consistency
    const values    = results.filter(r => r.data).map(r => r.data.value);
    const isConsistent = new Set(values).size <= 1;
    return {
      key,
      consistent: isConsistent,
      diverged:   !isConsistent,
      results,
      latency:    `${Date.now() - t0}ms`,
    };
  }

  // ── Sync partitioned node ─────────────────────
  syncNode(nodeId) {
    const target = this.getNode(nodeId);
    if (!target) return { error: 'Node not found' };
    const synced = [];
    // Collect latest data from all reachable healthy nodes
    for (const [id, node] of this.nodes) {
      if (id === nodeId || !node.isHealthy() || !this.canCommunicate(nodeId, id)) continue;
      for (const [key, entry] of node.data) {
        const result = target.applyReplication(key, entry);
        if (result.applied) synced.push({ key, fromNode: id });
      }
    }
    this._log('SYNC', { nodeId, syncedKeys: synced.length });
    return { nodeId, syncedKeys: synced.length, details: synced };
  }

  // ── Cluster snapshot ──────────────────────────
  snapshot() {
    const nodeSnapshots = {};
    for (const [id, node] of this.nodes) nodeSnapshots[id] = node.snapshot();

    const partitionList = [...this.partitions].map(p => {
      const [a, b] = p.split('-');
      return { between: [a, b] };
    });

    return {
      totalNodes:   this.nodes.size,
      onlineNodes:  this.getOnlineNodes().length,
      leaderId:     this.leaderId,
      quorumSize:   this.getQuorumSize(),
      partitions:   partitionList,
      stats:        { ...this.stats },
      nodes:        nodeSnapshots,
    };
  }

  reset() {
    for (const node of this.nodes.values()) {
      node.data.clear();
      node.setOnline();
      node.vectorClock = {};
      node.writeLog    = [];
      node.readLog     = [];
      node.stats       = { writes: 0, reads: 0, rejects: 0, conflicts: 0 };
    }
    this.partitions.clear();
    this.opLog  = [];
    this.stats  = { totalWrites: 0, totalReads: 0, partitionEvents: 0, healEvents: 0 };
    this._electLeader();
  }
}

module.exports = Cluster;
