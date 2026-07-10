// ── Vector Clock Routes  /api/vector-clock ─────
const router = require('express').Router();
const vc     = require('../simulations/VectorClock');

router.get('/',      (req, res) => res.json(vc.getAllClocks()));
router.get('/demo',  (req, res) => res.json(vc.runDemo()));
router.post('/event', (req, res) => {
  const { nodeId, description } = req.body;
  if (!nodeId) return res.status(400).json({ error: 'nodeId required' });
  res.json(vc.localEvent(nodeId, description || 'write'));
});
router.post('/send', (req, res) => {
  const { fromNode, toNode, message } = req.body;
  if (!fromNode || !toNode) return res.status(400).json({ error: 'fromNode and toNode required' });
  res.json(vc.sendMessage(fromNode, toNode, message || 'sync'));
});
router.post('/compare', (req, res) => {
  const { clockA, clockB } = req.body;
  if (!clockA || !clockB) return res.status(400).json({ error: 'clockA and clockB required (objects)' });
  res.json(vc.compareClocks(clockA, clockB));
});
router.post('/reset', (req, res) => res.json(vc.reset()));

module.exports = router;
