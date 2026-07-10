// ================================================
// VECTOR CLOCK SIMULATION
// Mensimulasikan Vector Clock untuk melacak kausalitas
// dan mendeteksi konflik dalam sistem terdistribusi.
//
// Vector Clock: setiap node menyimpan counter untuk setiap node.
// { node1: 2, node2: 1, node3: 3 }
//
// Rules:
//   - Increment own counter on every local event
//   - Merge (take max) on message receive
//   - Compare to determine order or detect concurrency
// ================================================

class VectorClockSimulation {
  constructor() {
    this.nodes    = ['node-A', 'node-B', 'node-C'];
    this.clocks   = {};
    this.eventLog = [];
    this._reset();
  }

  _reset() {
    this.clocks   = {};
    this.eventLog = [];
    for (const n of this.nodes) this.clocks[n] = {};
  }

  _get(nodeId)  { return { ...this.clocks[nodeId] }; }

  _increment(nodeId) {
    this.clocks[nodeId][nodeId] = (this.clocks[nodeId][nodeId] || 0) + 1;
    return { ...this.clocks[nodeId] };
  }

  _merge(nodeId, incomingClock) {
    for (const [n, v] of Object.entries(incomingClock)) {
      this.clocks[nodeId][n] = Math.max(this.clocks[nodeId][n] || 0, v);
    }
    this._increment(nodeId);
    return { ...this.clocks[nodeId] };
  }

  static compare(a, b) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    let aGt = false, bGt = false;
    for (const k of keys) {
      const av = a[k] || 0, bv = b[k] || 0;
      if (av > bv) aGt = true;
      if (bv > av) bGt = true;
    }
    if (aGt && !bGt) return { order: 'A happened-before B is FALSE, A is NEWER', symbol: 'A > B' };
    if (bGt && !aGt) return { order: 'A happened-before B', symbol: 'A < B (A is older)' };
    if (!aGt && !bGt) return { order: 'Identical or both empty', symbol: 'A = B' };
    return { order: 'CONCURRENT — conflict!', symbol: 'A || B', conflict: true };
  }

  // ── Local event on a node ─────────────────────
  localEvent(nodeId, description = 'write') {
    if (!this.nodes.includes(nodeId)) return { error: `Unknown node: ${nodeId}` };
    const before = this._get(nodeId);
    const after  = this._increment(nodeId);
    const log    = { event: 'LOCAL', nodeId, description, clockBefore: before, clockAfter: after, at: new Date().toISOString() };
    this.eventLog.push(log);
    return log;
  }

  // ── Send message from A to B ──────────────────
  sendMessage(fromNode, toNode, message = 'data') {
    if (!this.nodes.includes(fromNode) || !this.nodes.includes(toNode)) {
      return { error: 'Invalid node IDs' };
    }
    // Sender increments
    const senderClock = this._increment(fromNode);
    // Receiver merges + increments
    const receiverClockBefore = this._get(toNode);
    const receiverClockAfter  = this._merge(toNode, senderClock);

    const log = {
      event:    'SEND',
      fromNode, toNode, message,
      senderClockAfterSend:   senderClock,
      receiverClockBefore,
      receiverClockAfter,
      explanation: `${toNode} merges ${fromNode}'s clock, then increments own. Ensures causality: ${toNode} knows about everything ${fromNode} knew.`,
      at: new Date().toISOString(),
    };
    this.eventLog.push(log);
    return log;
  }

  // ── Compare two clock snapshots ───────────────
  compareClocks(clockA, clockB) {
    return {
      clockA,
      clockB,
      result: VectorClockSimulation.compare(clockA, clockB),
      explanation: `
        If A < B: A happened before B (causally ordered)
        If A > B: B happened before A
        If A || B: Concurrent events — possible CONFLICT, need resolution strategy (LWW, merge, etc.)
      `.trim(),
    };
  }

  // ── Full demo scenario ────────────────────────
  runDemo() {
    this._reset();
    const steps = [];

    // Step 1: Each node does local write
    steps.push({ step: 1, description: 'node-A local write', ...this.localEvent('node-A', 'write x=1') });
    steps.push({ step: 2, description: 'node-B local write', ...this.localEvent('node-B', 'write y=2') });

    // Step 2: A sends to B (B learns about A's event)
    steps.push({ step: 3, description: 'node-A sends message to node-B', ...this.sendMessage('node-A', 'node-B', 'sync data') });

    // Step 3: B does another write, C does independent write
    steps.push({ step: 4, description: 'node-B local write after receiving from A', ...this.localEvent('node-B', 'write y=3') });
    steps.push({ step: 5, description: 'node-C local write (no communication yet)', ...this.localEvent('node-C', 'write z=10') });

    // Step 4: Compare B vs C — should be concurrent
    const clockB = this._get('node-B');
    const clockC = this._get('node-C');
    steps.push({
      step: 6,
      description: 'Compare node-B clock vs node-C clock — CONCURRENT (conflict)!',
      ...this.compareClocks(clockB, clockC),
    });

    // Step 5: C sends to A (A learns about C)
    steps.push({ step: 7, description: 'node-C sends to node-A', ...this.sendMessage('node-C', 'node-A', 'sync') });

    // Final clocks
    steps.push({
      step: 8,
      description: 'Final state of all vector clocks',
      finalClocks: {
        'node-A': this._get('node-A'),
        'node-B': this._get('node-B'),
        'node-C': this._get('node-C'),
      },
      explanation: 'Each clock entry [nodeX: N] means "I know about N events from nodeX"',
    });

    return {
      title:       'Vector Clock Demo',
      description: 'Tracking causality and detecting conflicts in distributed systems',
      nodes:       this.nodes,
      steps,
      eventLog:    this.eventLog,
    };
  }

  getAllClocks() {
    return {
      clocks:   { ...this.clocks },
      eventLog: this.eventLog.slice(-10),
    };
  }

  reset() { this._reset(); return { message: 'Vector clocks reset' }; }
}

module.exports = new VectorClockSimulation();
