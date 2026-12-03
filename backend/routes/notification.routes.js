import express from 'express';
import { requireRoles, paginate } from '../middleware/auth.js';
import { listNotifications, unreadCount, markRead, markAllRead } from '../services/notifications.js';

const router = express.Router();
const anyone = requireRoles('student', 'teacher', 'admin');

// GET /api/notifications?page=&limit=&unread=true  -> { data, total, unread }
router.get('/', anyone, paginate, async (req, res, next) => {
  try {
    const result = await listNotifications(req.session.user.id, {
      ...req.pagination, unreadOnly: req.query.unread === 'true',
    });
    return res.json(result);
  } catch (err) { next(err); }
});

// For the badge: GET /api/notifications/unread-count -> { unread }
router.get('/unread-count', anyone, async (req, res, next) => {
  try {
    return res.json({ unread: await unreadCount(req.session.user.id) });
  } catch (err) { next(err); }
});

router.patch('/read-all', anyone, async (req, res, next) => {
  try {
    return res.json({ updated: await markAllRead(req.session.user.id) });
  } catch (err) { next(err); }
});

router.patch('/:id/read', anyone, async (req, res, next) => {
  try {
    return res.json({ data: await markRead(req.session.user.id, req.params.id) });
  } catch (err) { next(err); }
});

export default router;
