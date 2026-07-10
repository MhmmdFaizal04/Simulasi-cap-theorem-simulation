// ── Network Partition Routes  /api/partition ───
const router = require('express').Router();
const np     = require('../simulations/NetworkPartition');

router.get('/',                     (req, res) => res.json(np.getStatus()));
router.get('/scenario/single-node', (req, res) => res.json(np.scenarioSingleNodeFailure(req.query.nodeId || 'node-3')));
router.get('/scenario/split-brain', (req, res) => res.json(np.scenarioSplitBrain()));
router.get('/scenario/cascading',   (req, res) => res.json(np.scenarioCascadingFailure()));
router.get('/scenario/partial',     (req, res) => res.json(np.scenarioPartialPartition()));
router.post('/heal',                (req, res) => res.json(np.healAndSync()));
router.post('/reset',               (req, res) => res.json(np.reset()));

module.exports = router;
