// ── Stats / Overview Routes  /api/stats ────────
const router = require('express').Router();
const cp     = require('../simulations/CPSystem');
const ap     = require('../simulations/APSystem');
const cl     = require('../simulations/ConsistencyLevels');
const np     = require('../simulations/NetworkPartition');

router.get('/', (req, res) => {
  res.json({
    title:     'CAP Theorem Simulation — Dashboard',
    timestamp: new Date().toISOString(),
    systems: {
      cp: cp.cluster.snapshot(),
      ap: ap.cluster.snapshot(),
      consistencyLevels: cl.cluster.snapshot(),
      networkPartition:  np.cluster.snapshot(),
    },
  });
});

router.get('/comparison', (req, res) => {
  res.json({
    title: 'CAP Theorem — System Comparison',
    theorem: {
      statement: 'A distributed system can only guarantee 2 of the 3 CAP properties simultaneously.',
      properties: {
        Consistency:        'Every read receives the most recent write or an error',
        Availability:       'Every request receives a response (not necessarily the latest data)',
        PartitionTolerance: 'System continues operating despite network partitions',
      },
    },
    systemTypes: [
      {
        type:        'CP System',
        guarantees:  ['Consistency', 'Partition Tolerance'],
        sacrifices:  ['Availability'],
        behavior:    'Rejects writes/reads when quorum cannot be met during partition',
        realWorld:   ['HBase', 'Zookeeper', 'etcd', 'MongoDB (majority write concern)', 'CockroachDB'],
        endpoint:    '/api/cp',
        demo:        'GET /api/cp/demo',
      },
      {
        type:        'AP System',
        guarantees:  ['Availability', 'Partition Tolerance'],
        sacrifices:  ['Strong Consistency'],
        behavior:    'Always accepts writes, data may diverge — eventual consistency',
        realWorld:   ['Cassandra', 'DynamoDB', 'CouchDB', 'Riak', 'DNS'],
        endpoint:    '/api/ap',
        demo:        'GET /api/ap/demo',
      },
      {
        type:        'CA System',
        guarantees:  ['Consistency', 'Availability'],
        sacrifices:  ['Partition Tolerance'],
        behavior:    'Works perfectly on single node or reliable network — fails during partition',
        realWorld:   ['PostgreSQL (single node)', 'MySQL (single node)', 'Traditional RDBMS'],
        note:        'Not practical for distributed systems — partitions are inevitable in real networks',
        endpoint:    'N/A (demonstrated via CP/AP when partition = 0)',
      },
    ],
    consistencyLevels: {
      description: 'Cassandra-style tunable consistency',
      levels: [
        { level: 'ONE',    nodes: 1, tradeOff: 'Fastest, least durable' },
        { level: 'TWO',    nodes: 2, tradeOff: 'Fast, better durability' },
        { level: 'QUORUM', nodes: 3, tradeOff: 'Balanced (n/2+1) — recommended' },
        { level: 'ALL',    nodes: 5, tradeOff: 'Strongest, slowest' },
      ],
      endpoint: '/api/consistency',
      demo:     'POST /api/consistency/compare',
    },
    vectorClock: {
      description: 'Track causality and detect conflicts in distributed systems',
      endpoint:    '/api/vector-clock',
      demo:        'GET /api/vector-clock/demo',
    },
    networkPartitions: {
      description: 'Simulate real-world partition scenarios',
      scenarios: [
        'Single node isolation',
        'Split-brain (two independent clusters)',
        'Cascading failure',
        'Partial partition (broken links)',
      ],
      endpoint: '/api/partition',
    },
  });
});

router.post('/reset-all', (req, res) => {
  cp.reset(); ap.reset(); cl.reset(); np.reset();
  res.json({ message: 'All systems reset', timestamp: new Date().toISOString() });
});

module.exports = router;
