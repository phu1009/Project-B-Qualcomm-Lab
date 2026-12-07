import { pool } from '../config/db.js';

export const getAllClasses = async ({ limit, offset }) => {
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT t.id, t.day_of_week, t.start_time, t.end_time,
              c.id AS course_id, c.name AS course_name, t.teacher_id, t.external_key
       FROM timetable t
       JOIN courses c ON c.id = t.course_id
       ORDER BY t.day_of_week, t.start_time
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    pool.query('SELECT COUNT(*) FROM timetable'),
  ]);
  return { data: rows.rows, total: parseInt(count.rows[0].count) };
};

export const getMyTimetable = async (userId) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.day_of_week, t.start_time, t.end_time,
            c.name AS course_name, t.teacher_id,
            (t.teacher_id = $1) AS is_teaching
     FROM timetable t
     JOIN courses c ON c.id = t.course_id
     WHERE t.teacher_id = $1
        OR EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = t.id AND tu.user_id = $1)
     ORDER BY t.day_of_week, t.start_time`,
    [userId]
  );
  return rows;
};

// Students of one class. Directory students who never logged in have no users
// row yet but are enrolled all the same, so the join is a LEFT JOIN.
export const getClassStudents = async (timetableId) => {
  const { rows } = await pool.query(
    `SELECT tu.user_id, u.created_at, tu.added_by_admin, (u.id IS NOT NULL) AS has_account
     FROM timetable_user tu
     LEFT JOIN users u ON u.id = tu.user_id
     WHERE tu.timetable_id = $1
     ORDER BY tu.user_id`,
    [timetableId]
  );
  return rows;
};

export const getClassById = async (id) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.course_id, t.day_of_week, t.start_time, t.end_time, t.teacher_id, t.external_key,
            c.name AS course_name
     FROM timetable t
     LEFT JOIN courses c ON c.id = t.course_id
     WHERE t.id = $1`,
    [id]
  );
  return rows[0] ?? null;
};

// Every class slot with one student's enrolment, for the admin's enrol picker.
// Grouped by course so several sessions of one course sit together.
export const getClassesForStudent = async (userId) => {
  const { rows } = await pool.query(
    `SELECT t.id, t.day_of_week, t.start_time, t.end_time, t.teacher_id, t.external_key,
            c.name AS course_name,
            (tu.user_id IS NOT NULL) AS enrolled,
            COALESCE(tu.added_by_admin, false) AS added_by_admin,
            (SELECT COUNT(*)::int FROM timetable_user x WHERE x.timetable_id = t.id) AS student_count
     FROM timetable t
     JOIN courses c ON c.id = t.course_id
     LEFT JOIN timetable_user tu ON tu.timetable_id = t.id AND tu.user_id = $1
     ORDER BY c.name, t.day_of_week, t.start_time, t.id`,
    [userId]
  );
  return rows;
};

// Another class of this person (attending or teaching) on the same day whose
// time overlaps class `timetableId`, or null.
export const findClash = async (userId, timetableId) => {
  const { rows } = await pool.query(
    `SELECT o.id, o.day_of_week, o.start_time, o.end_time, o.teacher_id, c.name AS course_name
     FROM timetable t
     JOIN timetable o ON o.id <> t.id AND o.day_of_week = t.day_of_week
                     AND o.start_time < t.end_time AND t.start_time < o.end_time
     JOIN courses c ON c.id = o.course_id
     WHERE t.id = $2
       AND (o.teacher_id = $1
            OR EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = o.id AND tu.user_id = $1))
     ORDER BY o.start_time
     LIMIT 1`,
    [userId, timetableId]
  );
  return rows[0] ?? null;
};

export const getEnrolment = async (timetableId, userId) => {
  const { rows } = await pool.query(
    'SELECT added_by_admin FROM timetable_user WHERE timetable_id = $1 AND user_id = $2',
    [timetableId, userId]
  );
  return rows[0] ?? null;
};

export const addEnrolment = async (db, timetableId, userId) => {
  const { rowCount } = await db.query(
    `INSERT INTO timetable_user (timetable_id, user_id, added_by_admin)
     VALUES ($1, $2, true) ON CONFLICT DO NOTHING`,
    [timetableId, userId]
  );
  return rowCount > 0;
};

// Only enrolment the admin added can be removed: the directory's comes back at the next sync.
export const removeEnrolment = async (timetableId, userId) => {
  const { rowCount } = await pool.query(
    'DELETE FROM timetable_user WHERE timetable_id = $1 AND user_id = $2 AND added_by_admin',
    [timetableId, userId]
  );
  return rowCount > 0;
};

export const createClass = async (courseId, dayOfWeek, startTime, endTime, teacherId = null) => {
  const { rows } = await pool.query(
    `INSERT INTO timetable (course_id, day_of_week, start_time, end_time, teacher_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [courseId, dayOfWeek, startTime, endTime, teacherId]
  );
  return rows[0];
};

export const updateClass = async (id, courseId, dayOfWeek, startTime, endTime, teacherId) => {
  // teacherId undefined keeps the current teacher; null clears it.
  const { rows } = await pool.query(
    `UPDATE timetable
     SET course_id = $1, day_of_week = $2, start_time = $3, end_time = $4,
         teacher_id = CASE WHEN $6 THEN $7 ELSE teacher_id END
     WHERE id = $5
     RETURNING *`,
    [courseId, dayOfWeek, startTime, endTime, id, teacherId !== undefined, teacherId ?? null]
  );
  return rows[0] ?? null;
};

export const deleteClass = async (id) => {
  const { rows } = await pool.query(
    `DELETE FROM timetable WHERE id = $1 RETURNING *`,
    [id]
  );
  return rows[0] ?? null;
};

export const getTodaySessions = async () => {
  const { rows } = await pool.query(
    `SELECT t.id, t.start_time, t.end_time, c.name AS course_name
     FROM timetable t
     JOIN courses c ON c.id = t.course_id
     WHERE t.day_of_week = EXTRACT(DOW FROM NOW())
     ORDER BY t.start_time`
  );
  return rows;
};
