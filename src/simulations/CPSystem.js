// ================================================
// CP SYSTEM SIMULATION
// Mensimulasikan sistem yang memilih
// CONSISTENCY + PARTITION TOLERANCE (mengorbankan AVAILABILITY)
//
// Contoh nyata: HBase, Zookeeper, MongoDB (w: majority),
//               etcd, CockroachDB
//
// Aturan:
//   - Setiap write harus diakui oleh QUORUM node
//   - Jika quorum tidak terpenuhi → TOLAK write
//   - Read selalu dari leader (strong consistency)
//   - Saat partisi: node di luar quorum menjadi read-only / reject write
// ================================================
const Cluster = require('../core/Cluster');

class CPSystem {
  constructor() {
    this.cluster     = new Cluster();
    this.name        = 'CP System (HBase/ZooKeeper style)';
    this.description = 'Consistency + Partition Tolerance. Mengorbankan Availability saat partisi.';
    this.demoLog     = [];
  }

  _log(msg, data = {}) {
    this.demoLog.push({ msg, ...data, at: new Date().toISOString() });
    if (this.demoLog.length > 50) this.demoLog.shift();
  }

  // ── Write: Quorum required ────────────────────
  write(key, value) {
    const result = this.cluster.quorumWrite(key, value);
    this._log(result.success ? `WRITE OK: ${key}=${value}` : `WRITE REJECTED: ${key} — ${result.error}`, result);
    return result;
  }

  // ── Read: always from leader (strong consistency) ──
  read(key) {
    const leaderId = this.cluster.leaderId;
    if (!leaderId) return { error: 'No leader — system unavailable', capBehavior: 'CP: reject read, no leader' };
    return {
      ...this.cluster.readFromNode(key, leaderId),
      consistency: 'STRONG — read from leader only',
      capBehavior: 'CP: read only from leader to guarantee latest data',
    };
  }

  // ── Read all nodes (show consistency state) ───
  readAll(key) {
    return {
      ...this.cluster.readAll(key),
      consistency: 'STRONG — compare all nodes',
    };
  }

  // ── Partition: demonstrate CP behavior ────────
  demonstratePartition(nodeId) {
    const t0 = Date.now();
    this._log(`Partitioning ${nodeId}...`);
    const partition = this.cluster.partitionNode(nodeId);
    const quorum    = this.cluster.getQuorumSize();
    const reachable = this.cluster.getOnlineNodes().length;

    return {
      system:      this.name,
      action:      'PARTITION',
      partitioned: nodeId,
      quorumRequired: quorum,
      reachableNodes: reachable,
      quorumMet:   reachable >= quorum,
      behavior:    reachable >= quorum
        ? `Quorum still met (${reachable}/${quorum}). Writes continue for majority. Minority node ${nodeId} goes READ-ONLY.`
        : `Quorum NOT met (${reachable}/${quorum}). Writes REJECTED system-wide to preserve consistency.`,
      capNote:     'CP: System chooses consistency over availability. Some nodes may be unavailable.',
      clusterState: this.cluster.snapshot(),
      latency:     `${Date.now() - t0}ms`,
    };
  }

  healPartition(nodeId) {
    const result = this.cluster.healNode(nodeId);
    const sync   = this.cluster.syncNode(nodeId);
    this._log(`Healed ${nodeId}, synced ${sync.syncedKeys} keys`);
    return {
      system:  this.name,
      healed:  nodeId,
      syncResult: sync,
      behavior: 'Node rejoins cluster and syncs latest data from leader',
    };
  }

  // ── Full scenario demo ────────────────────────
  runDemo() {
    this.cluster.reset();
    const steps = [];

    // Step 1: Normal writes
    steps.push({ step: 1, description: 'Write data to cluster (all 5 nodes healthy)', ...this.write('product:1', 'Laptop Pro — v1') });
    steps.push({ step: 2, description: 'Write another key', ...this.write('user:1', 'Budi Santoso') });

    // Step 2: Read all — consistent
    steps.push({ step: 3, description: 'Read all nodes — should be consistent', ...this.readAll('product:1') });

    // Step 3: Partition node-4 and node-5
    const p1 = this.cluster.partitionNode('node-4');
    const p2 = this.cluster.partitionNode('node-5');
    steps.push({ step: 4, description: 'Partition node-4 and node-5 (2 nodes isolated)', partitioned: ['node-4', 'node-5'], quorumRequired: this.cluster.getQuorumSize(), reachable: this.cluster.getOnlineNodes().length });

    // Step 4: Write during partition — quorum still met (3/5 = quorum 3)
    steps.push({ step: 5, description: 'Write during partition — quorum=3, reachable=3, SHOULD SUCCEED', ...this.write('product:1', 'Laptop Pro — v2 (written during partition)') });

    // Step 5: Partition one more — quorum broken
    this.cluster.partitionNode('node-3');
    steps.push({ step: 6, description: 'Partition node-3 — now only 2 of 5 reachable, quorum BROKEN', quorumRequired: 3, reachable: this.cluster.getOnlineNodes().length });
    steps.push({ step: 7, description: 'Write attempt — SHOULD BE REJECTED (quorum not met)', ...this.write('product:1', 'Laptop Pro — v3 SHOULD FAIL') });

    // Step 6: Heal all
    this.cluster.healAll();
    steps.push({ step: 8, description: 'Heal all partitions', message: 'All nodes back online' });
    steps.push({ step: 9, description: 'Read all — consistency restored after sync', ...this.readAll('product:1') });

    return {
      system:      this.name,
      description: this.description,
      capTrade:    'SACRIFICES: Availability (writes rejected when quorum not met)',
      steps,
    };
  }

  getStatus() {
    return { system: this.name, description: this.description, cluster: this.cluster.snapshot() };
  }

  reset() { this.cluster.reset(); this.demoLog = []; return { message: 'CP system reset' }; }
}

module.exports = new CPSystem();
