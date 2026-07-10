// ── AP System Routes  /api/ap ─────────────────
const router = require('express').Router();
const ap     = require('../simulations/APSystem');

router.get('/',       (req, res) => res.json(ap.getStatus()));
router.get('/demo',   (req, res) => res.json(ap.runDemo()));
router.post('/write', (req, res) => {
  const { key, value, nodeId } = req.body;
  if (!key || value === undefined) return res.status(400).json({ error: 'key and value required' });
  res.json(ap.write(key, value, nodeId || null));
});
router.get('/read/:key',       (req, res) => res.json(ap.read(req.params.key, req.query.nodeId || null)));
router.get('/read-all/:key',   (req, res) => res.json(ap.readAll(req.params.key)));
router.post('/partition/:nodeId', (req, res) => res.json(ap.demonstratePartition(req.params.nodeId)));
router.post('/split-brain',    async (req, res, next) => {
  try {
    const { key, mainValue, partitionedNodeId, partitionedValue } = req.body;
    if (!key || !mainValue || !partitionedNodeId || !partitionedValue) {
      return res.status(400).json({ error: 'key, mainValue, partitionedNodeId, partitionedValue required' });
    }
    res.json(ap.simulateSplitBrainWrite(key, mainValue, partitionedNodeId, partitionedValue));
  } catch(e) { next(e); }
});
router.post('/heal/:nodeId',   (req, res) => res.json(ap.healAndResolve(req.params.nodeId)));
router.post('/reset',          (req, res) => res.json(ap.reset()));

module.exports = router;
