// ================================================
// DISTRIBUTED NODE
// Mensimulasikan sebuah node dalam sistem terdistribusi.
// Setiap node memiliki:
//   - data store (key-value)
//   - status: online / offline / partitioned
//   - vector clock untuk tracking versi data
//   - write/read log
// ================================================
const { v4: uuidv4 } = require('uuid');

class DistributedNode {
  constructor(id, region = 'unknown') {
    this.id       = id;           // e.g. "node-1"
    this.region   = region;       // e.g. "jakarta"
    this.status   = 'online';     // online | offline | partitioned
    this.data     = new Map();    // key → { value, version, timestamp, nodeId }
    this.writeLog = [];           // history of all writes
    this.readLog  = [];
    this.stats    = { writes: 0, reads: 0, rejects: 0, conflicts: 0 };
    this.vectorClock = {};        // { nodeId: counter }
    this.pendingSync = [];        // writes received while partitioned (for AP)
    this.createdAt = new Date().toISOString();
  }

  // ── Status ────────────────────────────────────
  setOnline()       { this.status = 'online';       return this; }
  setOffline()      { this.status = 'offline';      return this; }
  setPartitioned()  { this.status = 'partitioned';  return this; }

  isAvailable()     { return this.status === 'online' || this.status === 'partitioned'; }
  isHealthy()       { return this.status === 'online'; }

  // ── Vector Clock ──────────────────────────────
  incrementClock() {
    this.vectorClock[this.id] = (this.vectorClock[this.id] || 0) + 1;
    return { ...this.vectorClock };
  }

  mergeClock(incomingClock) {
    for (const [nid, tick] of Object.entries(incomingClock)) {
      this.vectorClock[nid] = Math.max(this.vectorClock[nid] || 0, tick);
    }
  }

  // Compare two vector clocks:
  // -1 = a < b (a is older),  1 = a > b (a is newer),  0 = concurrent
  static compareClocks(a, b) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    let aGreater = false, bGreater = false;
    for (const k of keys) {
      const av = a[k] || 0, bv = b[k] || 0;
      if (av > bv) aGreater = true;
      if (bv > av) bGreater = true;
    }
    if (aGreater && !bGreater) return 1;
    if (bGreater && !aGreater) return -1;
    if (!aGreater && !bGreater) return 0;
    return 'concurrent'; // conflict
  }

  // ── Write ─────────────────────────────────────
  write(key, value, options = {}) {
    const clock     = this.incrementClock();
    const version   = options.version || uuidv4().slice(0, 8);
    const timestamp = Date.now();

    const entry = {
      value,
      version,
      vectorClock: { ...clock },
      timestamp,
      writtenBy: this.id,
      writtenAt: new Date(timestamp).toISOString(),
    };

    this.data.set(key, entry);
    this.stats.writes++;

    const logEntry = { op: 'WRITE', key, value, version, nodeId: this.id, at: entry.writtenAt };
    this.writeLog.push(logEntry);
    if (this.writeLog.length > 50) this.writeLog.shift();

    return { ...entry, key };
  }

  // ── Read ──────────────────────────────────────
  read(key) {
    this.stats.reads++;
    const entry = this.data.get(key);
    const logEntry = { op: 'READ', key, found: !!entry, nodeId: this.id, at: new Date().toISOString() };
    this.readLog.push(logEntry);
    if (this.readLog.length > 50) this.readLog.shift();
    return entry ? { ...entry, key } : null;
  }

  delete(key) {
    const had = this.data.has(key);
    this.data.delete(key);
    return had;
  }

  // ── Sync (receive replicated write) ───────────
  applyReplication(key, entry) {
    const existing = this.data.get(key);
    if (existing) {
      const cmp = DistributedNode.compareClocks(entry.vectorClock, existing.vectorClock);
      if (cmp === -1) return { applied: false, reason: 'incoming is older' };
      if (cmp === 'concurrent') {
        this.stats.conflicts++;
        // Last-Write-Wins by timestamp
        if (entry.timestamp <= existing.timestamp) {
          return { applied: false, reason: 'LWW: existing is newer or same', conflict: true };
        }
      }
    }
    this.data.set(key, { ...entry });
    this.mergeClock(entry.vectorClock);
    return { applied: true };
  }

  // ── Snapshot ──────────────────────────────────
  snapshot() {
    return {
      id:          this.id,
      region:      this.region,
      status:      this.status,
      keyCount:    this.data.size,
      vectorClock: { ...this.vectorClock },
      stats:       { ...this.stats },
      data:        Object.fromEntries(
        [...this.data.entries()].map(([k, v]) => [k, { value: v.value, version: v.version, writtenBy: v.writtenBy }])
      ),
    };
  }
}

module.exports = DistributedNode;
