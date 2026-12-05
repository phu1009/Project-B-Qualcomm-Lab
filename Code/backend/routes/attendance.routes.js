import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { requireRoles } from '../middleware/auth.js';
import { requireKioskKey } from '../middleware/kioskKey.js';
import {
  cancelAtKiosk, claimAtKiosk, currentCheckIn, kioskDisplay, scanKioskCode, verifyAtKiosk,
} from '../services/attendanceService.js';
import { createChallenge } from '../services/faceChallenge.js';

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

// Liveness challenge for face registration (check-ins get theirs from /claim):
// -> { challenge_id, poses: e.g. ['left', 'straight', 'right'], expires_in, yaw_flip }
kioskRouter.post('/challenge', kioskLimiter, requireKioskKey, (_req, res) => res.json({ data: createChallenge() }));

// The kiosk screen polls this about once a second: { display_id? } ->
//   { display_id, code: 'KIOSK:...' (shown as a QR for the app to scan), expires_at,
//     claim: null | { claim_id, user_id, course_name, challenge, attempts_left } once scanned }
const displayLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  keyGenerator: (req) => `kiosk-display:${ipKeyGenerator(req.ip)}`,
  message: { message: 'Too many requests.' },
  standardHeaders: true,
  legacyHeaders: false,
});
kioskRouter.post('/display', displayLimiter, requireKioskKey, (req, res) => {
  res.json({ data: kioskDisplay(req.body ?? {}) });
});

// Step 1 without a phone: { user_id } typed at the kiosk.
//   -> { status: 'claimed', claim_id, user_id, course_name, challenge, attempts_left } | { status: 'already', ... }
kioskRouter.post('/claim', kioskLimiter, requireKioskKey, wrap(async (req, res) => {
  res.json({ data: await claimAtKiosk(req.body ?? {}) });
}));

// Cancel / "Not me": { claim_id } -> { cancelled }
kioskRouter.post('/cancel', kioskLimiter, requireKioskKey, (req, res) => {
  res.json({ data: cancelAtKiosk(req.body ?? {}) });
});

// Step 2, face: { claim_id, challenge_id, frames: [one image per pose] }
//   -> { status: 'ok' | 'already' | 'rejected' | 'no_match', message, attempts_left?, challenge? }
kioskRouter.post('/verify', kioskLimiter, requireKioskKey, wrap(async (req, res) => {
  res.json({ data: await verifyAtKiosk(req.body ?? {}) });
}));

// ── App (logged-in student or teacher) ───────────────────────────────────────
export const attendanceRouter = express.Router();
const borrower = requireRoles('student', 'teacher');

// The person scanned the kiosk screen's code: { code: 'KIOSK:...' } ->
//   { status: 'claimed' | 'already', course_name, start_time, message }
attendanceRouter.post('/scan', borrower, wrap(async (req, res) => {
  res.json({ data: await scanKioskCode(req.session.user, req.body ?? {}) });
}));

// The class open now, whether the person is checked in, and whether a check-in is
// in progress at a kiosk (polled after scanning).
attendanceRouter.get('/current', borrower, wrap(async (req, res) => {
  res.json({ data: await currentCheckIn(req.session.user) });
}));
