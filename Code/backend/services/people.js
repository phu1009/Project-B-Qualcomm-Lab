// Who is a student or teacher here: the school directory (mockDirectory.js) plus
// the accounts the lab admin created (users.created_by set, see accountService.js).
import { pool } from '../config/db.js';
import { getMockTeachers, getMockUser } from './mockDirectory.js';

const BORROWER_ROLES = ['student', 'teacher'];

// -> { id, role } or null
export const findPerson = async (id, db = pool) => {
  const known = await getMockUser(id);
  if (known) return known;
  const { rows } = await db.query(
    `SELECT u.id, r.name AS role
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = $1 AND u.created_by IS NOT NULL AND r.name = ANY($2::text[])`,
    [id, BORROWER_ROLES],
  );
  return rows[0] ?? null;
};

// Directory teachers first, then admin-made ones: [{ id, role: 'teacher' }]
export const listTeachers = async (db = pool) => {
  const teachers = await getMockTeachers();
  const known = new Set(teachers.map((t) => t.id));
  const { rows } = await db.query(
    `SELECT u.id, 'teacher' AS role
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'teacher' AND u.created_by IS NOT NULL
      ORDER BY u.id`,
  );
  return [...teachers, ...rows.filter((row) => !known.has(row.id))];
};
