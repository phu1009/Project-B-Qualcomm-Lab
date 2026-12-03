import { pool } from '../config/db.js';
import { getMockTeachers } from './mockDirectory.js';

// Every teacher the system knows: the school directory's teachers plus teacher
// accounts the lab admin created on the Accounts page. Used wherever a teacher
// is picked (class teacher, request approver, supervising teacher), so a newly
// created teacher works exactly like a directory teacher.
export const getAllTeachers = async () => {
  const fromDirectory = await getMockTeachers();
  const known = new Set(fromDirectory.map((t) => t.id));
  const { rows } = await pool.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'teacher' ORDER BY u.created_at, u.id`,
  );
  return [
    ...fromDirectory,
    ...rows.filter((row) => !known.has(row.id)).map((row) => ({ id: row.id, role: 'teacher' })),
  ];
};
