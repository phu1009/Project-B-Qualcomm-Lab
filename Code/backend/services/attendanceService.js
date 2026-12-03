// Class attendance: the kiosk identifies a face (1:N), and if that person has a
// class whose check-in window is open, shows a one-time QR (ATT:<token>). The
// person's own app redeems it, which writes one `attendance` row per class session.
//
// Window (lab time): ATTENDANCE_OPEN_BEFORE_MIN (10) minutes before the class
// starts until ATTENDANCE_OPEN_AFTER_MIN (20) minutes after it starts.
// Tokens: random 32 bytes, only their SHA-256 stored, ATTENDANCE_TOKEN_SECONDS (60), single use.
// Alerts to admins: 3+ failed identifications in a row within 10 minutes (once per
// streak), and every anti-spoofing hit.
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { labTimeZone } from './borrowRules.js';
import { postFace } from './faceClient.js';
import { adminIds, formatLabTime, notify } from './notifications.js';

const minutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const openBefore = () => minutes('ATTENDANCE_OPEN_BEFORE_MIN', 10);
const openAfter = () => minutes('ATTENDANCE_OPEN_AFTER_MIN', 20);
const tokenSeconds = () => minutes('ATTENDANCE_TOKEN_SECONDS', 60) || 60;
const FAIL_STREAK = 3;
const FAIL_WINDOW_MIN = 10;
const TOKEN_PATTERN = /^ATT:([A-Za-z0-9_-]{43})$/;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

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
        AND (SELECT ts FROM now_local)::time
              BETWEEN t.start_time - make_interval(mins => $3)
                  AND t.start_time + make_interval(mins => $4)
      ORDER BY t.start_time
      LIMIT 1`,
    [userId, labTimeZone(), openBefore(), openAfter()],
  );
  return rows[0] ?? null;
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
    body: `${streak.length} faces in a row were not recognised at the kiosk in the last ${FAIL_WINDOW_MIN} minutes.`,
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

const RETRY = 'We could not recognise you. Please look at the camera and try again.';

// Kiosk: who is this, and can they check in right now?
// Returns { status: 'ok' | 'no_class' | 'already' | 'retry' | 'rejected', message, ... }.
export const identifyAtKiosk = async ({ image_b64 } = {}) => {
  if (typeof image_b64 !== 'string' || image_b64.length < 100)
    throw new AppError('A camera frame is required', 400);

  let result;
  try {
    result = await postFace('/face/identify', { image_b64 });
  } catch (error) {
    if (error.statusCode !== 422) throw error; // face service down etc.
    if (error.reason === 'spoof') {
      await recordEvent(pool, 'spoof');
      await alertSpoof(pool);
    }
    // no face / several faces / too small / spoof: tell the person, not a failed ID
    return { status: 'rejected', reason: error.reason ?? null, message: error.message };
  }

  let userId = null;
  if (result.match) {
    const { rows } = await pool.query('SELECT user_id FROM user_faces WHERE file_name = $1', [result.match]);
    userId = rows[0]?.user_id ?? null;
  }
  if (!userId) {
    await recordEvent(pool, result.reason === 'ambiguous' ? 'ambiguous' : 'no_match');
    await alertOnFailStreak(pool);
    return { status: 'retry', message: RETRY };
  }
  await recordEvent(pool, 'identified', userId);

  const session = await findOpenSession(pool, userId);
  if (!session) {
    return { status: 'no_class', user_id: userId, message: 'No class check-in is open for you right now.' };
  }
  const { rows: existing } = await pool.query(
    `SELECT 1 FROM attendance WHERE user_id = $1 AND timetable_id = $2 AND session_date = $3`,
    [userId, session.timetable_id, session.session_date],
  );
  const base = {
    user_id: userId,
    course_name: session.course_name,
    start_time: String(session.start_time).slice(0, 5),
  };
  if (existing[0]) return { ...base, status: 'already', message: 'Already checked in.' };

  const token = crypto.randomBytes(32).toString('base64url');
  const { rows } = await pool.query(
    `INSERT INTO attendance_tokens (token_hash, user_id, timetable_id, session_date, expires_at)
     VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5))
     RETURNING expires_at`,
    [sha256(token), userId, session.timetable_id, session.session_date, tokenSeconds()],
  );
  return {
    ...base,
    status: 'ok',
    message: 'Scan this code with Check in in your app.',
    qr: `ATT:${token}`,
    expires_at: rows[0].expires_at,
  };
};

// App: redeem the kiosk's QR with the logged-in session.
export const checkIn = async (user, { qr_text } = {}) => {
  const match = typeof qr_text === 'string' ? TOKEN_PATTERN.exec(qr_text.trim()) : null;
  if (!match) throw new AppError('This is not an attendance code from the kiosk', 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT t.*, (t.expires_at <= NOW()) AS expired, c.name AS course_name
         FROM attendance_tokens t
         JOIN timetable tt ON tt.id = t.timetable_id
         JOIN courses c ON c.id = tt.course_id
        WHERE t.token_hash = $1
        FOR UPDATE OF t`,
      [sha256(match[1])],
    );
    const token = rows[0];
    if (!token) throw new AppError('This attendance code is not valid', 404);
    if (token.user_id !== user.id) throw new AppError('This code was made for someone else', 403);
    if (token.used_at) throw new AppError('This code was already used', 409);
    if (token.expired) throw new AppError('This code has expired. Show your face at the kiosk again.', 410);

    await client.query('UPDATE attendance_tokens SET used_at = NOW() WHERE id = $1', [token.id]);
    const { rows: inserted } = await client.query(
      `INSERT INTO attendance (user_id, timetable_id, session_date, kiosk_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, timetable_id, session_date) DO NOTHING
       RETURNING id, user_id, timetable_id, session_date, kiosk_at, checked_in_at`,
      [user.id, token.timetable_id, token.session_date, token.kiosk_at],
    );
    if (!inserted[0]) throw new AppError('Already checked in', 409);
    await notify(client, [user.id], {
      type: 'attendance_recorded',
      title: `Attendance recorded: ${token.course_name}`,
      body: `Checked in at ${formatLabTime(inserted[0].checked_in_at)}.`,
      data: { attendance_id: inserted[0].id, timetable_id: token.timetable_id },
    });
    await client.query('COMMIT');
    return { ...inserted[0], course_name: token.course_name };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Old tokens are useless after a minute; keep a day for debugging. Startup.
export const pruneAttendanceTokens = async () => {
  const { rowCount } = await pool.query(
    "DELETE FROM attendance_tokens WHERE expires_at < NOW() - INTERVAL '1 day'",
  );
  return rowCount;
};
