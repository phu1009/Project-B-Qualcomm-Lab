// Demo data that works at any hour.
//
//   npm run seed:demo                     class slot starting now (lab time)
//   npm run seed:demo -- --starts-in 60   ...starting in 60 minutes ("class in one hour")
//   npm run seed:demo -- --minutes 45     ...lasting 45 minutes (default 90)
//
// Syncs the mock directory's classes, then creates or moves the 'demo-now' slot:
// course "Embedded Systems", taught by teacher1, students user1-user4. user5 stays
// without classes (register their face at the kiosk). Every item is linked to the
// demo course so anything can be borrowed during the slot. Everyone is checked out
// of the demo class, so check-in can be shown again. Safe to run repeatedly.
import 'dotenv/config';
import { pool } from '../config/db.js';
import { syncMockClasses, upsertClassSlot } from '../services/classSync.js';
import bcrypt from 'bcrypt';
import { syncRealDevices } from './realDevices.js';
import { getMockUsers } from '../services/mockDirectory.js';

const DEMO_KEY = 'demo-now';
const DEMO_COURSE = 'Embedded Systems';
const DEMO_TEACHER = 'teacher1';
const DEMO_STUDENTS = ['user1', 'user2', 'user3', 'user4'];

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
    const times = await demoSlotTimes(client, { startsIn, minutes, timeZone });
    const { timetableId, courseId } = await upsertClassSlot(client, {
      key: DEMO_KEY,
      course: DEMO_COURSE,
      ...times,
      teacher_id: DEMO_TEACHER,
      student_ids: DEMO_STUDENTS,
    });
    // Check-in can be demonstrated again: nobody is checked in to the demo class.
    const { rowCount: checkedOut } = await client.query(
      'DELETE FROM attendance WHERE timetable_id = $1', [timetableId]);
    const { rowCount: linked } = await client.query(
      `INSERT INTO course_item (course_id, item_id)
       SELECT $1, i.id FROM items i
        WHERE NOT EXISTS (SELECT 1 FROM course_item ci WHERE ci.course_id = $1 AND ci.item_id = i.id)`,
      [courseId],
    );
    await client.query('COMMIT');
    return { synced, devices, passwords, timetableId, linked, checkedOut, timeZone, ...times };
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
  console.log(`Synced ${result.synced} mock class slot(s).`);
  console.log(`Real devices: ${result.devices.items} item(s) ready; removed `
    + `${result.devices.removed.items} placeholder item(s) and ${result.devices.removed.slots} all-day test slot(s).`);
  if (result.devices.labsRenamed) console.log(`Labs renamed: ${result.devices.labsRenamed} (Qualcomm Lab, Asia Lab).`);
  console.log(`Demo class (timetable ${result.timetableId}): ${days[result.day_of_week]} `
    + `${result.start_time}-${result.end_time} ${result.timeZone}, ${DEMO_COURSE}, `
    + `teacher ${DEMO_TEACHER}, students ${DEMO_STUDENTS.join(', ')}.`);
  console.log(`Linked ${result.linked} more item(s) to ${DEMO_COURSE}.`);
  console.log(`Checked ${result.checkedOut} check-in(s) out of the demo class.`);
  console.log('user5 has no classes: register their face on the /face page.');
  console.log(`Demo accounts: password = ID (user1/user1, teacher1/teacher1); ${result.passwords} reset now.`);
  console.log('Accounts not created yet are created on first login with the password typed then.');
};

if (process.argv[1]?.endsWith('seedDemo.js')) {
  main()
    .then(() => pool.end())
    .catch(async (error) => { console.error(error.message); await pool.end(); process.exit(1); });
}
