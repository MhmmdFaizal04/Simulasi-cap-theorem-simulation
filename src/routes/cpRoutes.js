// ── CP System Routes  /api/cp ─────────────────
const router = require('express').Router();
const cp     = require('../simulations/CPSystem');

router.get('/',         (req, res) => res.json(cp.getStatus()));
router.get('/demo',     (req, res) => res.json(cp.runDemo()));
router.post('/write',   (req, res) => {
  const { key, value } = req.body;
  if (!key || value === undefined) return res.status(400).json({ error: 'key and value required' });
  res.json(cp.write(key, value));
});
router.get('/read/:key',       (req, res) => res.json(cp.read(req.params.key)));
router.get('/read-all/:key',   (req, res) => res.json(cp.readAll(req.params.key)));
router.post('/partition/:nodeId', (req, res) => res.json(cp.demonstratePartition(req.params.nodeId)));
router.post('/heal/:nodeId',      (req, res) => res.json(cp.healPartition(req.params.nodeId)));
router.post('/reset',  (req, res) => res.json(cp.reset()));

module.exports = router;
