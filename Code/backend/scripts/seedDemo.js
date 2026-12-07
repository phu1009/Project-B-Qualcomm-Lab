// Demo data that works at any hour.
//
//   npm run seed:demo                     class slot starting now (lab time)
//   npm run seed:demo -- --starts-in 60   ...starting in 60 minutes ("class in one hour")
//   npm run seed:demo -- --minutes 45     ...lasting 45 minutes (default 90)
//
// Every run: real devices and lab names (realDevices.js), and every item linked to
// every course, so anything can be borrowed during any class.
//
// The 'demo-now' class slot (created or moved to start now; everyone checked out
// of it, so check-in can be shown again) is made only when its people are set:
//   - backend/.env: DEMO_TEACHER (an admin-made teacher), DEMO_COURSE (course
//     name) and DEMO_STUDENTS (comma-separated student ids, optional);
//   - or, with MOCK_DIRECTORY=on, the made-up directory: "Embedded Systems",
//     teacher1, user1-user4 (and their passwords are reset to their ids).
// Safe to run repeatedly.
import 'dotenv/config';
import { pool } from '../config/db.js';
import { syncMockClasses, upsertClassSlot } from '../services/classSync.js';
import bcrypt from 'bcrypt';
import { syncRealDevices } from './realDevices.js';
import { getMockUsers, mockDirectoryOn } from '../services/mockDirectory.js';
import { findPerson, listTeachers } from '../services/people.js';

const DEMO_KEY = 'demo-now';

const splitIds = (text) => String(text ?? '').split(',').map((id) => id.trim()).filter(Boolean);

// Who the demo class is for: -> { course, teacher, students, skipped } or { missing }.
export const demoPeople = async (db, env = process.env) => {
  if (mockDirectoryOn())
    return { course: 'Embedded Systems', teacher: 'teacher1', students: ['user1', 'user2', 'user3', 'user4'], skipped: [] };
  const teacher = (env.DEMO_TEACHER || '').trim();
  const course = (env.DEMO_COURSE || '').replace(/\s+/g, ' ').trim();
  if (!teacher || !course) return { missing: 'DEMO_TEACHER and DEMO_COURSE are not set' };
  if (!(await listTeachers(db)).some((t) => t.id === teacher))
    return { missing: `DEMO_TEACHER "${teacher}" is not a teacher account` };
  const students = [];
  const skipped = [];
  for (const id of splitIds(env.DEMO_STUDENTS)) {
    const person = await findPerson(id, db);
    if (person?.role === 'student') students.push(id); else skipped.push(id);
  }
  return { course, teacher, students, skipped };
};

const argValue = (name, fallback) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return fallback;
  const value = Number(process.argv[i + 1]);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} needs a whole number of minutes`);
  return value;
};

// Lab-local start/end for a slot beginning `startsIn` minutes from now; the end is
// capped at 23:59 because a timetable slot cannot cross midnight.
export const demoSlotTimes = async (db, { startsIn, minutes, timeZone }) => {
  const { rows } = await db.query(
    `WITH t AS (
       SELECT date_trunc('minute', NOW() AT TIME ZONE $1) + make_interval(mins => $2) AS starts
     )
     SELECT EXTRACT(DOW FROM starts)::int AS day_of_week,
            to_char(starts, 'HH24:MI') AS start_time,
            to_char(LEAST(starts + make_interval(mins => $3),
                          date_trunc('day', starts) + INTERVAL '23 hours 59 minutes'), 'HH24:MI') AS end_time
       FROM t`,
    [timeZone, startsIn, minutes],
  );
  return rows[0];
};

// Demo convenience: every directory account that already exists gets its ID as
// password (user1/user1, teacher1/teacher1, ...), so the presenters never get
// locked out by a password typed at an earlier first login.
export const resetDemoPasswords = async (db) => {
  const ids = (await getMockUsers()).map((u) => u.id);
  const { rows } = await db.query('SELECT id, password_hash FROM users WHERE id = ANY($1::text[])', [ids]);
  let changed = 0;
  for (const row of rows) {
    if (row.password_hash && await bcrypt.compare(row.id, row.password_hash)) continue;
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [row.id, await bcrypt.hash(row.id, 10)]);
    changed += 1;
  }
  return changed;
};

export const seedDemo = async ({ startsIn = 0, minutes = 90 } = {}) => {
  const timeZone = process.env.LAB_TIMEZONE || 'Asia/Bangkok';
  const synced = await syncMockClasses();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const devices = await syncRealDevices(client);
    const passwords = await resetDemoPasswords(client);
    const people = await demoPeople(client);
    let demo = null;
    if (!people.missing) {
      const times = await demoSlotTimes(client, { startsIn, minutes, timeZone });
      const { timetableId } = await upsertClassSlot(client, {
        key: DEMO_KEY,
        course: people.course,
        ...times,
        teacher_id: people.teacher,
        student_ids: people.students,
      });
      // Check-in can be demonstrated again: nobody is checked in to the demo class.
      const { rowCount: checkedOut } = await client.query(
        'DELETE FROM attendance WHERE timetable_id = $1', [timetableId]);
      demo = { timetableId, checkedOut, ...people, ...times };
    }
    // Every course may use every item (there is no per-course item list to edit).
    const { rowCount: linked } = await client.query(
      `INSERT INTO course_item (course_id, item_id)
       SELECT c.id, i.id FROM courses c CROSS JOIN items i
        WHERE NOT EXISTS (SELECT 1 FROM course_item ci WHERE ci.course_id = c.id AND ci.item_id = i.id)`);
    await client.query('COMMIT');
    return { synced, devices, passwords, demo, missing: people.missing ?? null, linked, timeZone,
      // kept for callers of the old shape
      timetableId: demo?.timetableId, checkedOut: demo?.checkedOut ?? 0 };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const main = async () => {
  const result = await seedDemo({
    startsIn: argValue('--starts-in', 0),
    minutes: argValue('--minutes', 90),
  });
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  if (result.synced) console.log(`Synced ${result.synced} made-up directory class slot(s) (MOCK_DIRECTORY=on).`);
  console.log(`Real devices: ${result.devices.items} item(s) ready; removed `
    + `${result.devices.removed.items} placeholder item(s) and ${result.devices.removed.slots} all-day test slot(s).`);
  if (result.devices.labsRenamed) console.log(`Labs renamed: ${result.devices.labsRenamed} (Qualcomm Lab, Asia Lab).`);
  console.log(`Linked ${result.linked} more course-item pair(s): every course may use every item.`);
  const demo = result.demo;
  if (demo) {
    console.log(`Demo class (timetable ${demo.timetableId}): ${days[demo.day_of_week]} `
      + `${demo.start_time}-${demo.end_time} ${result.timeZone}, ${demo.course}, `
      + `teacher ${demo.teacher}, students ${demo.students.join(', ') || 'none'}.`);
    if (demo.skipped.length) console.log(`Not student accounts, left out: ${demo.skipped.join(', ')}.`);
    console.log(`Checked ${demo.checkedOut} check-in(s) out of the demo class.`);
  } else {
    console.log(`No demo class: ${result.missing}.`);
    console.log('  Create the class on the admin Classes page, or set DEMO_TEACHER, DEMO_COURSE and');
    console.log('  DEMO_STUDENTS in backend/.env for a class that starts whenever seed:demo runs.');
  }
  if (result.passwords) console.log(`Made-up directory accounts: password = ID; ${result.passwords} reset now.`);
};

if (process.argv[1]?.endsWith('seedDemo.js')) {
  main()
    .then(() => pool.end())
    .catch(async (error) => { console.error(error.message); await pool.end(); process.exit(1); });
}
