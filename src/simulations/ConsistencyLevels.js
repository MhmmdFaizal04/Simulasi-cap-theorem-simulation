// ================================================
// CONSISTENCY LEVELS SIMULATION
// Mensimulasikan level konsistensi seperti di Cassandra:
//
//   ONE    — tulis/baca ke 1 node saja (fastest, lowest consistency)
//   TWO    — tulis/baca ke 2 node
//   QUORUM — tulis/baca ke mayoritas node (n/2+1)
//   ALL    — tulis/baca ke SEMUA node (strongest, slowest)
//
// Trade-off: semakin tinggi konsistensi → semakin lambat & kurang available
// ================================================
const Cluster = require('../core/Cluster');

const LEVELS = ['ONE', 'TWO', 'QUORUM', 'ALL'];

class ConsistencyLevels {
  constructor() {
    this.cluster = new Cluster();
  }

  _requiredNodes(level) {
    const total  = this.cluster.nodes.size; // 5
    const quorum = this.cluster.getQuorumSize(); // 3
    switch (level) {
      case 'ONE':    return 1;
      case 'TWO':    return 2;
      case 'QUORUM': return quorum;
      case 'ALL':    return total;
      default:       throw new Error(`Unknown consistency level: ${level}. Use: ${LEVELS.join(', ')}`);
    }
  }

  // ── Write with consistency level ──────────────
  write(key, value, level = 'QUORUM') {
    const t0       = Date.now();
    const required = this._requiredNodes(level);
    const available = this.cluster.getAllNodes().filter(n => n.isAvailable());

    if (available.length < required) {
      return {
        success:  false,
        level,
        required,
        available: available.length,
        error:    `Not enough nodes. Need ${required} for ${level}, only ${available.length} available.`,
        latency:  `${Date.now() - t0}ms`,
      };
    }

    // Write to first available node, replicate to enough nodes
    const primary = available[0];
    const entry   = primary.write(key, value);
    const acked   = [primary.id];

    // Replicate to satisfy level
    for (const node of available.slice(1)) {
      if (acked.length >= required) break;
      if (this.cluster.canCommunicate(primary.id, node.id)) {
        node.applyReplication(key, entry);
        acked.push(node.id);
      }
    }

    if (acked.length < required) {
      return {
        success:  false,
        level,
        required,
        ackedBy:  acked.length,
        error:    `Could not replicate to enough nodes for ${level} consistency`,
        latency:  `${Date.now() - t0}ms`,
      };
    }

    // Background replicate to rest
    const rest = available.filter(n => !acked.includes(n.id));
    const bgReplicated = [];
    for (const node of rest) {
      if (this.cluster.canCommunicate(primary.id, node.id)) {
        node.applyReplication(key, entry);
        bgReplicated.push(node.id);
      }
    }

    return {
      success:          true,
      level,
      key, value,
      version:          entry.version,
      required,
      ackedBy:          acked,
      backgroundReplicated: bgReplicated,
      explanation:      this._writeExplanation(level, required, acked.length),
      latency:          `${Date.now() - t0}ms`,
    };
  }

  // ── Read with consistency level ───────────────
  read(key, level = 'QUORUM') {
    const t0       = Date.now();
    const required = this._requiredNodes(level);
    const available = this.cluster.getAllNodes().filter(n => n.isAvailable());

    if (available.length < required) {
      return {
        success:  false,
        level,
        required,
        available: available.length,
        error:    `Not enough nodes. Need ${required} for ${level} read.`,
        latency:  `${Date.now() - t0}ms`,
      };
    }

    // Read from 'required' nodes and find latest
    const reads = [];
    for (const node of available.slice(0, required)) {
      const data = node.read(key);
      reads.push({ nodeId: node.id, region: node.region, data });
    }

    // Return newest value (highest vector clock / timestamp)
    let latest = null;
    for (const r of reads) {
      if (!r.data) continue;
      if (!latest || r.data.timestamp > latest.timestamp) latest = r.data;
    }

    return {
      success:     true,
      level,
      key,
      data:        latest,
      found:       !!latest,
      readFrom:    reads.map(r => ({ nodeId: r.nodeId, value: r.data?.value ?? null })),
      required,
      explanation: this._readExplanation(level, required),
      latency:     `${Date.now() - t0}ms`,
    };
  }

  _writeExplanation(level, required, acked) {
    const map = {
      ONE:    'ONE: Write acknowledged by 1 node. Fastest but data may be lost if that node fails before replicating.',
      TWO:    'TWO: Write acknowledged by 2 nodes. Better durability, slightly slower.',
      QUORUM: `QUORUM: Write acknowledged by ${required} nodes (majority). Balances performance and consistency.`,
      ALL:    'ALL: Write acknowledged by ALL nodes. Strongest consistency, slowest, and least available.',
    };
    return map[level] || level;
  }

  _readExplanation(level, required) {
    const map = {
      ONE:    'ONE: Read from 1 node. Fastest but may return stale data.',
      TWO:    'TWO: Read from 2 nodes, return latest. Better freshness.',
      QUORUM: `QUORUM: Read from ${required} nodes, return latest. Guarantees reading latest write if write used QUORUM too.`,
      ALL:    'ALL: Read from ALL nodes, return latest. Guaranteed fresh but slowest.',
    };
    return map[level] || level;
  }

  // ── Compare all levels side by side ───────────
  compareAll(key, value) {
    this.cluster.reset();
    const results = {};
    for (const level of LEVELS) {
      this.cluster.reset();
      results[level] = {
        write: this.write(key, value, level),
        read:  this.read(key, level),
      };
    }
    return {
      key, value,
      comparison: results,
      summary: LEVELS.map(l => ({
        level:        l,
        nodesRequired: this._requiredNodes(l),
        writeSuccess: results[l].write.success,
        readFound:    results[l].read.found,
        writeLatency: results[l].write.latency,
        tradeOff:     l === 'ONE' ? 'Fastest, lowest consistency' :
                      l === 'TWO' ? 'Fast, low consistency' :
                      l === 'QUORUM' ? 'Balanced (recommended)' :
                      'Slowest, highest consistency',
      })),
    };
  }

  getStatus() {
    return { cluster: this.cluster.snapshot(), availableLevels: LEVELS };
  }

  reset() { this.cluster.reset(); return { message: 'Consistency levels system reset' }; }
}

module.exports = new ConsistencyLevels();
