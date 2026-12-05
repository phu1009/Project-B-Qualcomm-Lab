// Copies the directory's classes into timetable / timetable_user. Idempotent:
// runs at every backend start, and from the seed scripts. Rows are matched by
// timetable.external_key; admin-made classes (no key) are never touched.
import { pool } from '../config/db.js';
import { getMockClasses } from './mockDirectory.js';

const upsertCourse = async (client, name) => {
  const { rows } = await client.query(
    `INSERT INTO courses (name) VALUES ($1)
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [name],
  );
  return rows[0].id;
};

// Inserts or updates one keyed class slot and makes its enrolment exactly `studentIds`.
export const upsertClassSlot = async (client, {
  key, course, day_of_week, start_time, end_time, teacher_id, student_ids,
}) => {
  const courseId = await upsertCourse(client, course);
  const { rows } = await client.query(
    `INSERT INTO timetable (external_key, course_id, day_of_week, start_time, end_time, teacher_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (external_key) DO UPDATE
       SET course_id = EXCLUDED.course_id, day_of_week = EXCLUDED.day_of_week,
           start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
           teacher_id = EXCLUDED.teacher_id
     RETURNING id`,
    [key, courseId, day_of_week, start_time, end_time, teacher_id ?? null],
  );
  const timetableId = rows[0].id;
  // Students the admin enrolled by hand, or created, stay (see migrations 019 and 021).
  await client.query(
    `DELETE FROM timetable_user tu
      WHERE tu.timetable_id = $1 AND NOT (tu.user_id = ANY($2::varchar[])) AND NOT tu.added_by_admin
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = tu.user_id AND u.created_by IS NOT NULL)`,
    [timetableId, student_ids],
  );
  await client.query(
    `INSERT INTO timetable_user (timetable_id, user_id)
     SELECT $1, unnest($2::varchar[])
     ON CONFLICT DO NOTHING`,
    [timetableId, student_ids],
  );
  return { timetableId, courseId };
};

export const syncMockClasses = async () => {
  const classes = await getMockClasses();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const slot of classes) await upsertClassSlot(client, slot);
    await client.query('COMMIT');
    return classes.length;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
