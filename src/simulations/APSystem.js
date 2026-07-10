// ================================================
// AP SYSTEM SIMULATION
// Mensimulasikan sistem yang memilih
// AVAILABILITY + PARTITION TOLERANCE (mengorbankan CONSISTENCY)
//
// Contoh nyata: Cassandra, DynamoDB, CouchDB, Riak
//
// Aturan:
//   - Setiap write SELALU diterima oleh node yang available
//   - Tidak ada quorum requirement
//   - Data disebarkan ke node yang bisa dijangkau
//   - Node yang terpartisi mungkin punya data lama → STALE READ
//   - Saat partisi sembuh → resolve conflict (LWW / merge)
// ================================================
const Cluster = require('../core/Cluster');

class APSystem {
  constructor() {
    this.cluster     = new Cluster();
    this.name        = 'AP System (Cassandra/DynamoDB style)';
    this.description = 'Availability + Partition Tolerance. Mengorbankan Consistency saat partisi.';
    this.demoLog     = [];
  }

  _log(msg, data = {}) {
    this.demoLog.push({ msg, ...data, at: new Date().toISOString() });
    if (this.demoLog.length > 50) this.demoLog.shift();
  }

  // ── Write: always accept ──────────────────────
  write(key, value, targetNodeId = null) {
    const result = this.cluster.apWrite(key, value, targetNodeId);
    this._log(`AP WRITE: ${key}=${value} → node ${result.writtenTo}`, result);
    return result;
  }

  // ── Read: from any available node ─────────────
  read(key, nodeId = null) {
    const target = nodeId
      ? this.cluster.getNode(nodeId)
      : this.cluster.getAllNodes().find(n => n.isAvailable());

    if (!target) return { error: 'No available nodes' };

    return {
      ...this.cluster.readFromNode(key, target.id),
      consistency: 'EVENTUAL — may be stale if node was partitioned',
      capBehavior: 'AP: read from any available node for maximum availability',
    };
  }

  // ── Read all — show divergence ─────────────────
  readAll(key) {
    return {
      ...this.cluster.readAll(key),
      consistency: 'EVENTUAL — nodes may have different values during partition',
    };
  }

  // ── Demonstrate Partition + Divergence ────────
  demonstratePartition(nodeId) {
    const t0 = Date.now();
    this._log(`Partitioning ${nodeId}...`);
    this.cluster.partitionNode(nodeId);
    return {
      system:    this.name,
      action:    'PARTITION',
      partitioned: nodeId,
      behavior:  `Node ${nodeId} is isolated but STILL ACCEPTS WRITES. Data will diverge from main cluster.`,
      capNote:   'AP: System chooses availability over consistency. All nodes keep accepting requests.',
      clusterState: this.cluster.snapshot(),
      latency:   `${Date.now() - t0}ms`,
    };
  }

  // ── Simulate conflict: write to both sides of partition ──
  simulateSplitBrainWrite(key, mainValue, partitionedNodeId, partitionedValue) {
    const t0 = Date.now();
    // Write to main cluster
    const mainResult  = this.cluster.apWrite(key, mainValue);
    // Write to isolated node
    const pNode = this.cluster.getNode(partitionedNodeId);
    let partResult = null;
    if (pNode && pNode.isAvailable()) {
      const entry = pNode.write(key, partitionedValue);
      partResult  = { writtenTo: partitionedNodeId, value: partitionedValue, version: entry.version };
    }

    const allReads = this.cluster.readAll(key);
    return {
      action:          'SPLIT_BRAIN_WRITE',
      mainWrite:       { value: mainValue, nodes: mainResult.replicated },
      partitionedWrite: partResult,
      diverged:        allReads.diverged,
      nodeValues:      allReads.results.map(r => ({ nodeId: r.nodeId, value: r.data?.value ?? null })),
      explanation:     'Both sides of partition accepted conflicting writes — this is the consistency trade-off in AP systems.',
      latency:         `${Date.now() - t0}ms`,
    };
  }

  healAndResolve(nodeId) {
    const before = this.cluster.readAll('');
    this.cluster.healNode(nodeId);
    const sync = this.cluster.syncNode(nodeId);
    this._log(`Healed ${nodeId}, resolved with LWW`);
    return {
      system:     this.name,
      healed:     nodeId,
      resolution: 'Last-Write-Wins (LWW) by timestamp',
      syncResult: sync,
      behavior:   'After heal, node syncs and conflicts resolved by LWW. Data converges to eventual consistency.',
    };
  }

  // ── Full scenario demo ────────────────────────
  runDemo() {
    this.cluster.reset();
    const steps = [];

    // Step 1: Normal writes
    steps.push({ step: 1, description: 'Write initial data (all 5 nodes healthy)', ...this.write('inventory:phone', '100 units') });
    steps.push({ step: 2, description: 'Write to another key', ...this.write('inventory:laptop', '50 units') });

    // Step 2: Partition node-4 from rest
    this.cluster.partitionNode('node-4');
    steps.push({ step: 3, description: 'Partition node-4 (isolated)', nodeId: 'node-4', clusterState: this.cluster.snapshot() });

    // Step 3: Write to main cluster
    steps.push({ step: 4, description: 'Write to main cluster (node-4 cannot receive this)', ...this.write('inventory:phone', '90 units (sold 10)') });

    // Step 4: Write to isolated node-4 (split brain)
    const n4 = this.cluster.getNode('node-4');
    const splitEntry = n4.write('inventory:phone', '95 units (sold 5 on node-4)');
    steps.push({ step: 5, description: 'Write to isolated node-4 — SPLIT BRAIN', key: 'inventory:phone', value: '95 units', writtenTo: 'node-4', note: 'Node-4 accepted write independently — divergence begins' });

    // Step 5: Read all — show divergence
    const readResult = this.cluster.readAll('inventory:phone');
    steps.push({ step: 6, description: 'Read all nodes — DATA DIVERGED!', ...readResult, explanation: 'Different nodes have different values for the same key. This is the consistency trade-off.' });

    // Step 6: Heal and resolve
    this.cluster.healNode('node-4');
    this.cluster.syncNode('node-4');
    const afterHeal = this.cluster.readAll('inventory:phone');
    steps.push({ step: 7, description: 'Heal partition and sync — LWW resolves conflict', ...afterHeal, resolution: 'Last-Write-Wins: most recent timestamp wins' });

    return {
      system:      this.name,
      description: this.description,
      capTrade:    'SACRIFICES: Strong Consistency (nodes may return stale/conflicting data during partition)',
      steps,
    };
  }

  getStatus() {
    return { system: this.name, description: this.description, cluster: this.cluster.snapshot() };
  }

  reset() { this.cluster.reset(); this.demoLog = []; return { message: 'AP system reset' }; }
}

module.exports = new APSystem();
