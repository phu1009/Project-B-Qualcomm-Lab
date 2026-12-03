import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { requireRoles } from '../middleware/auth.js';
import { requireKioskKey } from '../middleware/kioskKey.js';
import { checkIn, identifyAtKiosk } from '../services/attendanceService.js';

const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { next(err); }
};

// ── Kiosk (X-Kiosk-Key, no user session) ─────────────────────────────────────
export const kioskRouter = express.Router();

// The kiosk sends a frame only when it sees a face, then cools down; this cap
// is a safety net against a runaway client.
const kioskLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.KIOSK_RATE_LIMIT_MAX) || 60,
  keyGenerator: (req) => `kiosk:${ipKeyGenerator(req.ip)}`,
  message: { message: 'Too many attempts. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Setup screen: is this key right?
kioskRouter.get('/ping', requireKioskKey, (_req, res) => res.json({ ok: true }));

// { image_b64 } -> { status: ok | no_class | already | retry | rejected, message, qr?, user_id? }
kioskRouter.post('/identify', kioskLimiter, requireKioskKey, wrap(async (req, res) => {
  res.json({ data: await identifyAtKiosk(req.body ?? {}) });
}));

// ── App (logged-in student or teacher) ───────────────────────────────────────
export const attendanceRouter = express.Router();

// { qr_text: 'ATT:<token>' } scanned from the kiosk
attendanceRouter.post('/check-in', requireRoles('student', 'teacher'), wrap(async (req, res) => {
  const record = await checkIn(req.session.user, req.body ?? {});
  res.status(201).json({ message: `Checked in to ${record.course_name}`, data: record });
}));
