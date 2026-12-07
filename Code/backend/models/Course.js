import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';

export const COURSE_NAME_MAX = 120;

export const getAllCourses = async () => {
  const { rows } = await pool.query('SELECT * FROM courses ORDER BY name');
  return rows;
};

// "  COS40006   Project B " -> "COS40006 Project B"; refuses empty or too long names.
export const cleanCourseName = (name) => {
  const value = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (value.length < 2) throw new AppError('Type the course name (at least 2 characters)', 400);
  if (value.length > COURSE_NAME_MAX)
    throw new AppError(`Course name must be at most ${COURSE_NAME_MAX} characters`, 400);
  return value;
};

// The course with this name (letter case ignored), created if it is new. A new
// course may use every lab item in its classes (course_item), so students can
// borrow during class straight away.
export const findOrCreateCourse = async (name, db = pool) => {
  const value = cleanCourseName(name);
  const { rows: found } = await db.query(
    'SELECT id FROM courses WHERE lower(name) = lower($1) ORDER BY id LIMIT 1', [value]);
  if (found[0]) return found[0].id;
  const { rows } = await db.query(
    `INSERT INTO courses (name) VALUES ($1)
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [value],
  );
  const id = rows[0].id;
  await db.query(
    `INSERT INTO course_item (course_id, item_id)
     SELECT $1, i.id FROM items i
      WHERE NOT EXISTS (SELECT 1 FROM course_item ci WHERE ci.course_id = $1 AND ci.item_id = i.id)`,
    [id],
  );
  return id;
};

// A course exists only through its classes: once no class uses it, it goes, so
// the Course suggestions list only names in use.
export const deleteCourseIfUnused = async (courseId, db = pool) => {
  if (!courseId) return false;
  const { rowCount } = await db.query(
    `DELETE FROM courses c WHERE c.id = $1
        AND NOT EXISTS (SELECT 1 FROM timetable t WHERE t.course_id = c.id)`,
    [courseId],
  );
  return rowCount > 0;
};
