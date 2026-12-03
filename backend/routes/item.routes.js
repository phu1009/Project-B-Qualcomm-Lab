import express from 'express';
import { requireRoles } from '../middleware/auth.js';
import { getCatalog, watchItem, unwatchItem } from '../services/watchService.js';

const router = express.Router();
const borrower = requireRoles('student', 'teacher');
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { next(err); }
};

// Every item with its unit counts and whether I'm watching it.
router.get('/catalog', borrower, wrap(async (req, res) => {
  res.json({ data: await getCatalog(req.session.user.id) });
}));

// "Notify me" for an item with no borrowable unit right now.
router.post('/:id/watch', borrower, wrap(async (req, res) => {
  res.status(201).json({ data: await watchItem(req.session.user.id, req.params.id) });
}));

router.delete('/:id/watch', borrower, wrap(async (req, res) => {
  res.json({ data: await unwatchItem(req.session.user.id, req.params.id) });
}));

export default router;
