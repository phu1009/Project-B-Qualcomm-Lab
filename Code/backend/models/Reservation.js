import { pool } from '../config/db.js';

// scope: 'active' (default) = not returned yet; 'returned'; 'all'.
export const getUserReservations = async (user_id, { limit, offset }, scope = 'active') => {
  const filter = scope === 'all' ? ''
    : scope === 'returned' ? 'AND actual_return_date IS NOT NULL'
      : 'AND actual_return_date IS NULL';
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT * FROM v_reservations
       WHERE user_id = $1
       ${filter}
       ORDER BY (actual_return_date IS NULL) DESC, borrow_date DESC
       LIMIT $2 OFFSET $3`,
      [user_id, limit, offset]
    ),
    pool.query(
      `SELECT COUNT(*) FROM v_reservations WHERE user_id = $1 ${filter}`,
      [user_id]
    ),
  ]);
  return { data: rows.rows, total: parseInt(count.rows[0].count) };
};

export const getAllReservations = async ({ limit, offset, status, userId, classId, dateFrom, dateTo }) => {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (status === 'not_returned') {
    conditions.push('actual_return_date IS NULL');
  } else if (status === 'overdue') {
    conditions.push('actual_return_date IS NULL AND due_at < NOW()');
  } else if (status === 'returned') {
    conditions.push('actual_return_date IS NOT NULL');
  }

  if (userId) {
    conditions.push(`user_id = $${idx++}`);
    params.push(userId);
  }

  if (classId) {
    conditions.push(`id IN (SELECT r2.id FROM reservations r2 WHERE r2.timetable_id = $${idx++})`);
    params.push(classId);
  }

  if (dateFrom) {
    conditions.push(`borrow_date >= $${idx++}`);
    params.push(dateFrom);
  }

  if (dateTo) {
    conditions.push(`borrow_date <= $${idx++}`);
    params.push(dateTo);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT * FROM v_reservations
       ${where}
       ORDER BY borrow_date DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset]
    ),
    pool.query(
      `SELECT COUNT(*) FROM v_reservations ${where}`,
      params
    ),
  ]);
  return { data: rows.rows, total: parseInt(count.rows[0].count) };
};

export const getReservationById = async (id) => {
  const { rows } = await pool.query(
    `SELECT * FROM v_reservations WHERE id = $1`,
    [id]
  );
  return rows[0] ?? null;
};

export const createReservation = async (client, {
  item_unit_id, user_id, timetable_id, permission_id, due_at,
}) => {
  const { rows } = await client.query(
    `INSERT INTO reservations (item_unit_id, user_id, timetable_id, permission_id, due_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (item_unit_id) WHERE actual_return_date IS NULL DO NOTHING
     RETURNING *`,
    [item_unit_id, user_id, timetable_id, permission_id, due_at]
  );
  return rows[0] ?? null;
};

export const markApproved = async (reservation_id) => {
  const { rows } = await pool.query(
    `UPDATE reservations
     SET approved = TRUE
     WHERE id = $1 AND approved IS NULL
     RETURNING *`,
    [reservation_id]
  );
  return rows[0] ?? null;
};

export const markMaintenance = async (reservation_id) => {
  const { rows } = await pool.query(
    `UPDATE reservations
     SET approved = FALSE
     WHERE id = $1 AND approved IS NULL
     RETURNING *`,
    [reservation_id]
  );
  return rows[0] ?? null;
};

// Pending returns (return submitted but not yet verified)
export const getPendingReturns = async ({ limit, offset }) => {
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT v.*,
              ko.empty_count AS checkout_empty, ko.sensor_count AS checkout_sensor,
              ko.two_sensor_count AS checkout_two_sensor,
              kr.empty_count AS return_empty, kr.sensor_count AS return_sensor,
              kr.two_sensor_count AS return_two_sensor, kr.status AS return_kit_status,
              so.detected_item_class AS checkout_detected, sr.detected_item_class AS return_detected,
              sr.status AS return_single_status,
              COALESCE((SELECT json_agg(json_build_object('id', p.id, 'kind', p.kind, 'taken_at', p.taken_at)
                                        ORDER BY (p.kind = 'official') DESC, p.taken_at DESC)
                          FROM return_photos p WHERE p.reservation_id = v.id), '[]') AS return_photos,
              CASE WHEN so.photo_file IS NOT NULL
                     THEN json_build_object('kind', 'single', 'scan_id', so.id, 'taken_at', so.captured_at)
                   WHEN ko.photo_file IS NOT NULL
                     THEN json_build_object('kind', 'kit', 'scan_id', ko.id, 'taken_at', ko.captured_at)
              END AS checkout_photo
         FROM v_reservations v
         LEFT JOIN kit_scans ko ON ko.reservation_id = v.id AND ko.purpose = 'checkout'
         LEFT JOIN kit_scans kr ON kr.reservation_id = v.id AND kr.purpose = 'return'
         LEFT JOIN single_item_scans so ON so.reservation_id = v.id AND so.purpose = 'checkout'
         LEFT JOIN single_item_scans sr ON sr.reservation_id = v.id AND sr.purpose = 'return'
        WHERE v.actual_return_date IS NOT NULL AND v.approved IS NULL
        ORDER BY (v.return_flag IS NULL), v.actual_return_date ASC
        LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    pool.query(
      `SELECT COUNT(*) FROM v_reservations
       WHERE actual_return_date IS NOT NULL AND approved IS NULL`
    ),
  ]);
  return { data: rows.rows, total: parseInt(count.rows[0].count) };
};

// Logs - all reservations with full history (including returned)
export const getReservationLogs = async ({ limit, offset, userId, classId, dateFrom, dateTo }) => {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (userId) {
    conditions.push(`user_id = $${idx++}`);
    params.push(userId);
  }
  if (classId) {
    conditions.push(`id IN (SELECT r2.id FROM reservations r2 WHERE r2.timetable_id = $${idx++})`);
    params.push(classId);
  }
  if (dateFrom) {
    conditions.push(`borrow_date >= $${idx++}`);
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push(`borrow_date <= $${idx++}`);
    params.push(dateTo);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT * FROM v_reservations
       ${where}
       ORDER BY borrow_date DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset]
    ),
    pool.query(
      `SELECT COUNT(*) FROM v_reservations ${where}`,
      params
    ),
  ]);
  return { data: rows.rows, total: parseInt(count.rows[0].count) };
};

// Dashboard stats
export const getDashboardStats = async () => {
  const { rows } = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE actual_return_date IS NULL) AS active_borrows,
       COUNT(*) FILTER (WHERE actual_return_date IS NOT NULL AND approved IS NULL) AS pending_returns,
       COUNT(*) FILTER (WHERE actual_return_date IS NULL AND due_at < NOW()) AS overdue_borrows
     FROM reservations`
  );
  return rows[0];
};