// ================================================
// NETWORK PARTITION SIMULATION
// Mensimulasikan berbagai skenario network partition
// dan dampaknya terhadap sistem terdistribusi.
//
// Skenario:
//   1. Single node isolation
//   2. Split-brain (cluster terbagi 2)
//   3. Cascading failure
//   4. Partial partition (beberapa link terputus)
// ================================================
const Cluster = require('../core/Cluster');

class NetworkPartitionSimulation {
  constructor() {
    this.cluster    = new Cluster();
    this.scenarioLog = [];
  }

  _log(scenario, data) {
    this.scenarioLog.push({ scenario, ...data, at: new Date().toISOString() });
  }

  // ── Scenario 1: Single node isolation ─────────
  scenarioSingleNodeFailure(nodeId = 'node-3') {
    this.cluster.reset();

    // Pre-partition: write to all nodes
    this.cluster.apWrite('data:1', 'version-before-partition');

    const beforeState = this.cluster.snapshot();

    // Isolate one node
    this.cluster.partitionNode(nodeId);

    // Write to main cluster (should not reach isolated node)
    const writeResult = this.cluster.apWrite('data:1', 'version-after-partition');

    // Write to isolated node independently
    const isolatedNode = this.cluster.getNode(nodeId);
    isolatedNode.write('data:1', 'version-from-isolated-node');

    // Read all — show divergence
    const readResult = this.cluster.readAll('data:1');

    this._log('SINGLE_NODE_FAILURE', { nodeId, writeResult, readResult });

    return {
      scenario:    '1. Single Node Isolation',
      description: `Node ${nodeId} is isolated from the rest of the cluster`,
      partitionedNode: nodeId,
      effects: {
        mainCluster:   `Nodes 1,2,4,5 continue normally. Writes propagate among them.`,
        isolatedNode:  `Node ${nodeId} continues accepting writes but diverges from main cluster.`,
        dataState:     readResult.consistent ? 'CONSISTENT' : 'DIVERGED',
      },
      beforePartition: beforeState,
      afterPartition:  this.cluster.snapshot(),
      readAll:         readResult,
      capImplication: {
        CP: `CP system would REJECT writes on ${nodeId} (not in quorum). Data stays consistent.`,
        AP: `AP system ACCEPTS writes on ${nodeId}. Data diverges — eventual consistency needed.`,
      },
    };
  }

  // ── Scenario 2: Split-Brain ───────────────────
  scenarioSplitBrain() {
    this.cluster.reset();

    // Write initial data
    this.cluster.apWrite('config:leader', 'node-1');

    // Split cluster into two halves: [node-1, node-2] vs [node-3, node-4, node-5]
    const groupA = ['node-1', 'node-2'];
    const groupB = ['node-3', 'node-4', 'node-5'];

    // Partition A from B
    for (const a of groupA) {
      for (const b of groupB) {
        this.cluster.partitionBetween(a, b);
      }
    }
    for (const b of groupB) this.cluster.getNode(b).setPartitioned();

    // Both sides elect their own "leader" and write conflicting data
    const nodeA1 = this.cluster.getNode('node-1');
    const nodeB3 = this.cluster.getNode('node-3');

    nodeA1.write('config:leader', 'node-1 (elected by group-A)');
    nodeB3.write('config:leader', 'node-3 (elected by group-B)');

    nodeA1.write('data:x', 'value-from-group-A');
    nodeB3.write('data:x', 'value-from-group-B');

    const readLeader = this.cluster.readAll('config:leader');
    const readData   = this.cluster.readAll('data:x');

    return {
      scenario:    '2. Split-Brain',
      description: 'Network partition splits cluster into two independent groups, each electing their own leader',
      groupA:      { nodes: groupA, leader: 'node-1 (self-elected)' },
      groupB:      { nodes: groupB, leader: 'node-3 (self-elected)' },
      conflicts: {
        'config:leader': readLeader,
        'data:x':        readData,
      },
      capImplication: {
        CP: 'CP: Minority group (group-A with 2/5) CANNOT form quorum. Rejects all writes. Only group-B (3/5) can write.',
        AP: 'AP: Both groups accept writes. Conflict must be resolved during partition heal.',
      },
      resolution: {
        LWW:   'Last-Write-Wins: most recent timestamp wins',
        merge: 'Application-level merge: combine changes from both sides',
        manual: 'Manual resolution: human decides which version is correct',
      },
      clusterState: this.cluster.snapshot(),
    };
  }

  // ── Scenario 3: Cascading Failure ─────────────
  scenarioCascadingFailure() {
    this.cluster.reset();
    this.cluster.apWrite('service:status', 'ALL_HEALTHY');

    const timeline = [];

    // t=0: node-5 fails
    this.cluster.getNode('node-5').setOffline();
    this.cluster.apWrite('service:status', 'node-5 DOWN');
    timeline.push({ t: 't+0s', event: 'node-5 went offline', onlineNodes: this.cluster.getOnlineNodes().length, quorumMet: this.cluster.getOnlineNodes().length >= this.cluster.getQuorumSize() });

    // t=1: node-4 partitioned
    this.cluster.partitionNode('node-4');
    timeline.push({ t: 't+1s', event: 'node-4 partitioned', onlineNodes: this.cluster.getOnlineNodes().length, quorumMet: this.cluster.getOnlineNodes().length >= this.cluster.getQuorumSize() });

    // t=2: node-3 also fails (cascade)
    this.cluster.getNode('node-3').setOffline();
    timeline.push({ t: 't+2s', event: 'node-3 offline (cascade)', onlineNodes: this.cluster.getOnlineNodes().length, quorumMet: this.cluster.getOnlineNodes().length >= this.cluster.getQuorumSize() });

    // t=3: Try to write — quorum broken
    const writeAttempt = this.cluster.quorumWrite('service:status', 'CRITICAL');
    timeline.push({ t: 't+3s', event: 'Write attempt', result: writeAttempt.success ? 'SUCCESS' : 'REJECTED', ...writeAttempt });

    return {
      scenario:    '3. Cascading Failure',
      description: 'Nodes fail one by one, showing the tipping point where quorum is lost',
      totalNodes:  this.cluster.nodes.size,
      quorumSize:  this.cluster.getQuorumSize(),
      timeline,
      finalState:  this.cluster.snapshot(),
      lesson:      `With ${this.cluster.nodes.size} nodes, quorum = ${this.cluster.getQuorumSize()}. When more than ${this.cluster.nodes.size - this.cluster.getQuorumSize()} nodes fail, CP system becomes unavailable.`,
    };
  }

  // ── Scenario 4: Partial Partition ─────────────
  scenarioPartialPartition() {
    this.cluster.reset();
    this.cluster.apWrite('data:shared', 'initial');

    // Only specific links are broken (not full isolation)
    this.cluster.partitionBetween('node-1', 'node-3');
    this.cluster.partitionBetween('node-2', 'node-4');

    // node-5 can talk to everyone
    const connectivity = [];
    for (const a of this.cluster.nodes.keys()) {
      for (const b of this.cluster.nodes.keys()) {
        if (a >= b) continue;
        connectivity.push({ from: a, to: b, canCommunicate: this.cluster.canCommunicate(a, b) });
      }
    }

    return {
      scenario:    '4. Partial Partition',
      description: 'Only specific network links are broken — not full node isolation',
      brokenLinks: [
        { from: 'node-1', to: 'node-3', status: 'BROKEN' },
        { from: 'node-2', to: 'node-4', status: 'BROKEN' },
      ],
      connectivity,
      explanation: 'Partial partitions are harder to detect than full node failures. Some reads may succeed while others fail depending on which path is taken.',
      clusterState: this.cluster.snapshot(),
    };
  }

  // ── Heal simulation ───────────────────────────
  healAndSync() {
    const before = this.cluster.snapshot();
    this.cluster.healAll();
    const synced = [];
    for (const node of this.cluster.nodes.keys()) {
      const result = this.cluster.syncNode(node);
      if (result.syncedKeys > 0) synced.push({ nodeId: node, ...result });
    }
    return {
      action:      'HEAL_ALL_AND_SYNC',
      before:      { partitions: before.partitions.length, onlineNodes: before.onlineNodes },
      after:       this.cluster.snapshot(),
      syncResults: synced,
      message:     'All partitions healed. Nodes synchronized via anti-entropy.',
    };
  }

  getStatus() { return this.cluster.snapshot(); }
  reset() { this.cluster.reset(); this.scenarioLog = []; return { message: 'Network partition simulation reset' }; }
}

module.exports = new NetworkPartitionSimulation();
