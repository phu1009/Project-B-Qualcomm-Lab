// Class attendance at the kiosk, in two steps: the person says who they are, then
// their face is checked against that one account (1:1, never a search of everyone).
//
//   1. Who: the kiosk screen shows a code (KIOSK:<random>, kioskDisplay) that the
//      person scans with the logged-in app (scanKioskCode), or they type their id at
//      the kiosk (claimAtKiosk). Either checks there is a class open for them and
//      holds a claim with a liveness challenge (faceChallenge.js); the kiosk picks
//      an app claim up on its next poll.
//   2. Face: verifyAtKiosk sends the challenge frames and the person's registered
//      face to the face service; on a match it writes the `attendance` row there and
//      then (one per person, class and date). Up to MAX_ATTEMPTS tries per claim.
//
// Window (lab time): ATTENDANCE_OPEN_BEFORE_MIN (10) minutes before the class
// starts until ATTENDANCE_OPEN_AFTER_MIN (20) minutes after it starts.
// Kiosk codes: random 24 bytes, in memory, new every KIOSK_CODE_SECONDS (20) and as
// soon as one is scanned; a code that just changed still works for 5 s.
// Alerts to admins: 3+ failed face checks in a row within 10 minutes (once per
// streak), and every anti-spoofing hit.
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { labTimeZone } from './borrowRules.js';
import { postFace } from './faceClient.js';
import { createChallenge, readFrames, takeChallenge } from './faceChallenge.js';
import { getUserFace } from './faceStorage.js';
import { adminIds, formatLabTime, notify } from './notifications.js';

const minutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const openBefore = () => minutes('ATTENDANCE_OPEN_BEFORE_MIN', 10);
const openAfter = () => minutes('ATTENDANCE_OPEN_AFTER_MIN', 20);
const codeSeconds = () => minutes('KIOSK_CODE_SECONDS', 20) || 20;
const FAIL_STREAK = 3;
const FAIL_WINDOW_MIN = 10;
const KIOSK_PATTERN = /^KIOSK:([A-Za-z0-9_-]{32})$/;
const CODE_GRACE_MS = 5000;
const DISPLAY_IDLE_MS = 10 * 60 * 1000;
const CLAIM_SECONDS = 120;
export const MAX_ATTEMPTS = 3;

// The class slot (if any) whose check-in window is open now for this person,
// as a student enrolled in it or as its teacher.
export const findOpenSession = async (db, userId) => {
  const { rows } = await db.query(
    `WITH now_local AS (SELECT NOW() AT TIME ZONE $2 AS ts)
     SELECT t.id AS timetable_id, c.name AS course_name, t.start_time, t.end_time,
            (SELECT ts FROM now_local)::date AS session_date
       FROM timetable t
       JOIN courses c ON c.id = t.course_id
      WHERE (t.teacher_id = $1
             OR EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = t.id AND tu.user_id = $1))
        AND t.day_of_week = EXTRACT(DOW FROM (SELECT ts FROM now_local))
        -- timestamps, not times of day: "10 min before 00:05" must not wrap to 23:55
        AND (SELECT ts FROM now_local)
              BETWEEN (SELECT ts FROM now_local)::date + t.start_time - make_interval(mins => $3)
                  AND (SELECT ts FROM now_local)::date + t.start_time + make_interval(mins => $4)
      ORDER BY t.start_time
      LIMIT 1`,
    [userId, labTimeZone(), openBefore(), openAfter()],
  );
  return rows[0] ?? null;
};

const alreadyCheckedIn = async (db, userId, session) => {
  const { rows } = await db.query(
    'SELECT 1 FROM attendance WHERE user_id = $1 AND timetable_id = $2 AND session_date = $3',
    [userId, session.timetable_id, session.session_date],
  );
  return Boolean(rows[0]);
};

const recordEvent = (db, kind, userId = null) =>
  db.query('INSERT INTO kiosk_events (kind, user_id) VALUES ($1, $2)', [kind, userId]);

// After a failure: if the last FAIL_STREAK events are all failures within the
// window, alert admins once for this streak (keyed by the streak's first event).
const alertOnFailStreak = async (db) => {
  const { rows } = await db.query(
    `SELECT id, kind FROM kiosk_events
      WHERE created_at > NOW() - make_interval(mins => $1)
      ORDER BY id DESC LIMIT 50`,
    [FAIL_WINDOW_MIN],
  );
  const streak = [];
  for (const row of rows) {
    if (row.kind === 'identified') break;
    streak.push(row);
  }
  if (streak.length < FAIL_STREAK) return 0;
  const first = streak[streak.length - 1];
  return notify(db, await adminIds(db), {
    type: 'face_alert',
    title: 'Repeated failed face check-ins',
    body: `${streak.length} face checks in a row did not match the account at the kiosk in the last ${FAIL_WINDOW_MIN} minutes.`,
    data: { failures: streak.length, since_event_id: first.id },
    dedupeKey: `face_fail_streak:${first.id}`,
  });
};

const alertSpoof = async (db) => {
  const { rows } = await db.query("SELECT id FROM kiosk_events WHERE kind = 'spoof' ORDER BY id DESC LIMIT 1");
  return notify(db, await adminIds(db), {
    type: 'face_alert',
    title: 'Possible spoofing at the kiosk',
    body: `A photo or screen was shown to the attendance kiosk at ${formatLabTime(new Date())}.`,
    data: { kiosk_event_id: rows[0]?.id },
    dedupeKey: `face_spoof:${rows[0]?.id}`,
  });
};

const sessionInfo = (session) => ({
  course_name: session.course_name,
  start_time: String(session.start_time).slice(0, 5),
});

// ── Claims: who is at the kiosk now ──────────────────────────────────────────
const claims = new Map(); // claim_id -> { userId, session, fileName, attempts, expiresAt, challenge }

const pruneClaims = () => {
  const now = Date.now();
  for (const [id, claim] of claims) if (claim.expiresAt <= now) claims.delete(id);
};

const NO_FACE = 'No face is registered for this account. Register at the face registration page first.';

const claimView = (claimId, claim) => ({
  status: 'claimed', claim_id: claimId, user_id: claim.userId, ...sessionInfo(claim.session),
  attempts_left: MAX_ATTEMPTS - claim.attempts, challenge: claim.challenge,
});

// The person is at a kiosk: 'already', or a claim (CLAIM_SECONDS) with its first challenge.
const startClaim = async (userId, session) => {
  const face = await getUserFace(userId);
  if (!face) throw new AppError(NO_FACE, 404, 'no_face');
  if (await alreadyCheckedIn(pool, userId, session))
    return { status: 'already', user_id: userId, ...sessionInfo(session), message: 'Already checked in.' };
  for (const [id, claim] of claims) if (claim.userId === userId) claims.delete(id); // one at a time
  const claimId = crypto.randomUUID();
  const claim = {
    userId, session, fileName: face.fileName, attempts: 0,
    expiresAt: Date.now() + CLAIM_SECONDS * 1000, challenge: createChallenge(),
  };
  claims.set(claimId, claim);
  return claimView(claimId, claim);
};

// App: the class open now, whether the person is checked in, and whether a check-in
// is in progress at a kiosk (polled after scanning the kiosk's code).
export const currentCheckIn = async (user) => {
  pruneClaims();
  const session = await findOpenSession(pool, user.id);
  if (!session) return { open: false, checked_in: false, at_kiosk: false };
  const { rows } = await pool.query(
    `SELECT checked_in_at FROM attendance WHERE user_id = $1 AND timetable_id = $2 AND session_date = $3`,
    [user.id, session.timetable_id, session.session_date],
  );
  return {
    open: true, ...sessionInfo(session),
    checked_in: Boolean(rows[0]), checked_in_at: rows[0]?.checked_in_at ?? null,
    at_kiosk: [...claims.values()].some((claim) => claim.userId === user.id),
  };
};

// ── Kiosk step 1a: the code on the kiosk screen, scanned by the app ──────────
// Each kiosk screen polls kioskDisplay about once a second. It shows the current
// code, and gets the claim once a logged-in app has scanned that code.
const displays = new Map(); // display_id -> { code, codeExpiresAt, previous, previousUntil, claimId, seenAt }

const newCode = (display, { keepPrevious }) => {
  const now = Date.now();
  display.previous = keepPrevious ? display.code : null;
  display.previousUntil = now + CODE_GRACE_MS;
  display.code = crypto.randomBytes(24).toString('base64url');
  display.codeExpiresAt = now + codeSeconds() * 1000;
};

const liveClaim = (display) => {
  const claim = display.claimId ? claims.get(display.claimId) : undefined;
  if (!claim) display.claimId = null;
  return claim;
};

// Kiosk: { display_id? } -> { display_id, code: 'KIOSK:...', expires_at, claim: null | claimed }
export const kioskDisplay = ({ display_id } = {}) => {
  pruneClaims();
  const now = Date.now();
  for (const [id, display] of displays) if (display.seenAt < now - DISPLAY_IDLE_MS) displays.delete(id);
  let id = typeof display_id === 'string' ? display_id : '';
  let display = displays.get(id);
  if (!display) {
    id = crypto.randomUUID();
    display = { claimId: null };
    newCode(display, { keepPrevious: false });
    displays.set(id, display);
  }
  display.seenAt = now;
  if (display.codeExpiresAt <= now) newCode(display, { keepPrevious: true });
  const claim = liveClaim(display);
  return {
    display_id: id, code: `KIOSK:${display.code}`, expires_at: new Date(display.codeExpiresAt).toISOString(),
    claim: claim ? claimView(display.claimId, claim) : null,
  };
};

const BUSY = 'Someone is checking in at this kiosk. Wait a moment and scan again.';

// App: the logged-in person scanned a kiosk's code.
// -> { status: 'claimed' | 'already', course_name, start_time, message }
export const scanKioskCode = async (user, { code } = {}) => {
  pruneClaims();
  const match = typeof code === 'string' ? KIOSK_PATTERN.exec(code.trim()) : null;
  if (!match) throw new AppError('That is not a kiosk check-in code. Scan the code on the kiosk screen.', 400, 'bad_code');
  const now = Date.now();
  const display = [...displays.values()].find((d) =>
    (d.code === match[1] && d.codeExpiresAt + CODE_GRACE_MS > now)
    || (d.previous === match[1] && d.previousUntil > now));
  if (!display) throw new AppError('That code has changed. Scan the code on the kiosk screen again.', 410, 'expired');
  if (liveClaim(display)) throw new AppError(BUSY, 409, 'busy');

  const session = await findOpenSession(pool, user.id);
  if (!session) throw new AppError('No class check-in is open for you right now.', 409, 'no_class');
  const result = await startClaim(user.id, session);
  if (result.status === 'already') return { status: 'already', ...sessionInfo(session), message: result.message };
  if (liveClaim(display)) { // someone else scanned it while this one was being looked up
    claims.delete(result.claim_id);
    throw new AppError(BUSY, 409, 'busy');
  }
  display.claimId = result.claim_id;
  newCode(display, { keepPrevious: false }); // a scanned code is used up
  return {
    status: 'claimed', ...sessionInfo(session),
    message: 'Now look at the kiosk camera, take off glasses and follow the arrows.',
  };
};

// ── Kiosk step 1b: no phone, the person types their id ───────────────────────
// { user_id } -> claimed (as kioskDisplay's claim) or { status: 'already', ... }
export const claimAtKiosk = async ({ user_id } = {}) => {
  pruneClaims();
  if (typeof user_id !== 'string' || !user_id.trim()) throw new AppError('Type your student or teacher id.', 400);
  const userId = user_id.trim();
  if (!(await getUserFace(userId))) throw new AppError(NO_FACE, 404, 'no_face');
  const session = await findOpenSession(pool, userId);
  if (!session) throw new AppError('No class check-in is open for this id right now.', 409, 'no_class');
  return startClaim(userId, session);
};

// Kiosk: Cancel / "Not me" drops the claim, so the kiosk is free again.
export const cancelAtKiosk = ({ claim_id } = {}) => ({
  cancelled: typeof claim_id === 'string' && claims.delete(claim_id),
});

// ── Kiosk step 2: is it really them? ─────────────────────────────────────────
// { claim_id, challenge_id, frames } ->
//   { status: 'ok', user_id, course_name, checked_in_at }
//   { status: 'rejected' | 'no_match', message, attempts_left, challenge? }  (try again
//     with the new challenge while attempts_left > 0)
const RETRY = 'That face does not match this account. Look at the camera and try again.';

export const verifyAtKiosk = async ({ claim_id, challenge_id, frames } = {}) => {
  pruneClaims();
  const claim = typeof claim_id === 'string' ? claims.get(claim_id) : undefined;
  if (!claim) throw new AppError('This check-in timed out. Please start again.', 400, 'claim_expired');
  const poses = takeChallenge(challenge_id);
  const images = readFrames(frames, poses);

  const failed = (body) => {
    claim.attempts += 1;
    const attemptsLeft = MAX_ATTEMPTS - claim.attempts;
    if (attemptsLeft <= 0) claims.delete(claim_id);
    else claim.expiresAt = Date.now() + CLAIM_SECONDS * 1000; // time for the next try
    return {
      ...body, user_id: claim.userId, attempts_left: Math.max(0, attemptsLeft),
      ...(attemptsLeft > 0 ? { challenge: createChallenge() } : {}),
    };
  };

  let verify;
  try {
    verify = (await postFace('/face/liveness', { poses, frames: images, reference_file: claim.fileName })).verify;
  } catch (error) {
    if (error.statusCode !== 422) throw error; // face service down etc.
    if (error.reason === 'spoof') {
      await recordEvent(pool, 'spoof', claim.userId);
      await alertSpoof(pool);
    }
    // no face / several / too small / spoof / wrong pose / face changed
    return failed({ status: 'rejected', reason: error.reason ?? null, step: error.step ?? null, message: error.message });
  }
  if (!verify?.match) {
    await recordEvent(pool, 'no_match', claim.userId);
    await alertOnFailStreak(pool);
    return failed({ status: 'no_match', message: RETRY });
  }

  claims.delete(claim_id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await recordEvent(client, 'identified', claim.userId);
    const { rows } = await client.query(
      `INSERT INTO attendance (user_id, timetable_id, session_date, kiosk_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, timetable_id, session_date) DO NOTHING
       RETURNING id, checked_in_at`,
      [claim.userId, claim.session.timetable_id, claim.session.session_date],
    );
    if (rows[0]) {
      await notify(client, [claim.userId], {
        type: 'attendance_recorded',
        title: `Attendance recorded: ${claim.session.course_name}`,
        body: `Checked in at ${formatLabTime(rows[0].checked_in_at)}.`,
        data: { attendance_id: rows[0].id, timetable_id: claim.session.timetable_id },
      });
    }
    await client.query('COMMIT');
    if (!rows[0]) return { status: 'already', user_id: claim.userId, ...sessionInfo(claim.session), message: 'Already checked in.' };
    return {
      status: 'ok', user_id: claim.userId, ...sessionInfo(claim.session),
      checked_in_at: rows[0].checked_in_at, message: `Checked in to ${claim.session.course_name}.`,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// attendance_tokens held the earlier phone-shown codes; nothing new is written there.
// Startup clears what is left.
export const pruneAttendanceTokens = async () => {
  const { rowCount } = await pool.query(
    "DELETE FROM attendance_tokens WHERE expires_at < NOW() - INTERVAL '1 day'",
  );
  return rowCount;
};
