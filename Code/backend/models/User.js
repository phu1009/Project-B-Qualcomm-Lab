import { pool } from '../config/db.js';

export const getUserByUserId = async (id) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.password_hash, r.name AS role
     FROM users u
     JOIN roles r ON u.role_id = r.id
     WHERE u.id = $1`,
    [id]
  );
  return rows[0] ?? null;
};

export const createUser = async (id, password_hash, role = 'student') => {
  const { rows } = await pool.query(
    `WITH new_user AS (
       INSERT INTO users (id, password_hash, role_id)
       VALUES ($1, $2, (SELECT id FROM roles WHERE name = $3)) 
       RETURNING id, role_id
     )
     SELECT nu.id, r.name AS role
     FROM new_user nu
     JOIN roles r ON r.id = nu.role_id`,
    [id, password_hash, role]
  );
  return rows[0];
};

// Accounts of one role for the admin's Accounts page, newest first. has_password
// is false for an account created at face registration that never logged in.
// enrolled_classes: class slots the person attends; teaching_classes: slots they teach.
export const getAccountsByRole = async (role) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.created_at, (u.password_hash <> '') AS has_password,
            (SELECT COUNT(*)::int FROM timetable_user tu WHERE tu.user_id = u.id) AS enrolled_classes,
            (SELECT COUNT(*)::int FROM timetable t WHERE t.teacher_id = u.id) AS teaching_classes
     FROM users u
     JOIN roles r ON u.role_id = r.id
     WHERE r.name = $1
     ORDER BY u.created_at DESC, u.id`,
    [role]
  );
  return rows;
};

export const setPasswordHash = async (id, password_hash) => {
  const { rowCount } = await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, password_hash]);
  return rowCount > 0;
};
