// In-app notifications. `notify` takes the caller's transaction client so a
// notification exists exactly when its event committed.
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { labTimeZone } from './borrowRules.js';

// Everything the app may receive. Later phases add request / watch / face types.
export const NOTIFICATION_TYPES = new Set([
  // the user's own
  'borrowed', 'returned', 'attendance_recorded', 'overdue', 'due_soon', 'class_soon',
  'item_available', 'request_approved', 'request_denied', 'return_resolved', 'class_enrolled',
  // a teacher's students
  'student_borrowed', 'student_returned', 'student_overdue',
  // admin
  'admin_borrowed', 'admin_overdue', 'return_check', 'new_request', 'face_alert',
]);

// Lab-local "14:30, 29 Nov" for notification text.
export const formatLabTime = (value) => new Intl.DateTimeFormat('en-GB', {
  timeZone: labTimeZone(), hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short',
}).format(new Date(value));

// Inserts one notification per recipient. Recipients with no users row (e.g. a
// teacher who never logged in) are skipped; with a dedupeKey, a recipient who
// already has that key gets nothing. Returns the number inserted.
export const notify = async (db, recipients, { type, title, body = '', data = {}, dedupeKey = null }) => {
  if (!NOTIFICATION_TYPES.has(type)) throw new Error(`unknown notification type: ${type}`);
  const ids = [...new Set(recipients.filter(Boolean))];
  if (ids.length === 0) return 0;
  const { rowCount } = await db.query(
    `INSERT INTO notifications (user_id, type, title, body, data, dedupe_key)
     SELECT u.id, $2, $3, $4, $5::jsonb, $6
       FROM users u
      WHERE u.id = ANY($1::varchar[])
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [ids, type, title, body, JSON.stringify(data), dedupeKey],
  );
  return rowCount;
};

export const adminIds = async (db) => {
  const { rows } = await db.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin'`,
  );
  return rows.map((row) => row.id);
};

// ── Reading (own notifications only) ─────────────────────────────────────────
export const listNotifications = async (userId, { limit, offset, unreadOnly = false }) => {
  const filter = unreadOnly ? 'AND read_at IS NULL' : '';
  const [rows, counts] = await Promise.all([
    pool.query(
      `SELECT id, type, title, body, data, created_at, read_at
         FROM notifications
        WHERE user_id = $1 ${filter}
        ORDER BY created_at DESC, id DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE TRUE ${unreadOnly ? 'AND read_at IS NULL' : ''})::int AS total,
              COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread
         FROM notifications WHERE user_id = $1`,
      [userId],
    ),
  ]);
  return { data: rows.rows, total: counts.rows[0].total, unread: counts.rows[0].unread };
};

export const unreadCount = async (userId) => {
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return rows[0].unread;
};

export const markRead = async (userId, id) => {
  const notificationId = Number(id);
  if (!Number.isSafeInteger(notificationId) || notificationId < 1)
    throw new AppError('Notification id must be a positive integer', 400);
  const { rows } = await pool.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND user_id = $2
      RETURNING id, read_at`,
    [notificationId, userId],
  );
  if (!rows[0]) throw new AppError('Notification not found', 404);
  return rows[0];
};

export const markAllRead = async (userId) => {
  const { rowCount } = await pool.query(
    'UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return rowCount;
};
