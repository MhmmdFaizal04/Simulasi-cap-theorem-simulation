// ── Consistency Level Routes  /api/consistency ─
const router = require('express').Router();
const cl     = require('../simulations/ConsistencyLevels');

router.get('/',     (req, res) => res.json({ ...cl.getStatus(), levels: ['ONE','TWO','QUORUM','ALL'] }));
router.post('/write', (req, res) => {
  const { key, value, level = 'QUORUM' } = req.body;
  if (!key || value === undefined) return res.status(400).json({ error: 'key, value, level required' });
  res.json(cl.write(key, value, level.toUpperCase()));
});
router.get('/read/:key', (req, res) => {
  const level = (req.query.level || 'QUORUM').toUpperCase();
  res.json(cl.read(req.params.key, level));
});
router.post('/compare', (req, res) => {
  const { key, value } = req.body;
  if (!key || value === undefined) return res.status(400).json({ error: 'key and value required' });
  res.json(cl.compareAll(key, value));
});
router.post('/reset', (req, res) => res.json(cl.reset()));

module.exports = router;
