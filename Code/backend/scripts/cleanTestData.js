// Removes the test data left from development, keeps everything real.
//
//   npm run clean:test-data              show what would be removed (changes nothing)
//   npm run clean:test-data -- --yes     back up the database, then remove it
//   npm run clean:test-data -- --yes --no-backup
//
// Stop the backend and the Python service first, and start them again afterwards
// (the Python face index lives in memory).
//
// Removed:
//   - the made-up directory accounts user1-user5 and teacher1-teacher3 (not ones the
//     admin created), with their loans, scans and photos, requests, check-ins,
//     notifications and registered faces (rows and image files);
//   - classes of the test courses cos1 and cos2, the made-up directory's classes,
//     and any class taught by a made-up teacher (the old demo class included);
//   - courses no class uses any more (cos1 and cos2 among them);
//   - requests that name a made-up teacher or a removed class.
// Kept: admin and admin-made accounts and their classes (a made-up student is just
// taken off the class list), items, units and QR links, kit types, labs.
// Units on loan to a removed account go back to Available.
import 'dotenv/config';
import fs   from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE_USERS } from '../services/mockDirectory.js';

export const TEST_COURSE_NAMES = ['cos1', 'cos2'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ids = (rows, key = 'id') => rows.map((row) => row[key]);

// What would go: computed inside the caller's transaction, changes nothing.
export const planCleanup = async (db) => {
  const fixtureIds = FIXTURE_USERS.map((u) => u.id);
  // Only rows nobody created on the Accounts page (an admin may reuse an id later).
  const { rows: users } = await db.query(
    `SELECT u.id FROM users u WHERE u.id = ANY($1::varchar[]) AND u.created_by IS NULL ORDER BY u.id`,
    [fixtureIds],
  );
  const { rows: madeByAdmin } = await db.query(
    'SELECT id FROM users WHERE id = ANY($1::varchar[]) AND created_by IS NOT NULL', [fixtureIds]);
  const keep = new Set(ids(madeByAdmin));
  const userIds = fixtureIds.filter((id) => !keep.has(id));
  const teacherIds = FIXTURE_USERS.filter((u) => u.role === 'teacher' && !keep.has(u.id)).map((u) => u.id);

  const { rows: classes } = await db.query(
    `SELECT t.id, c.name AS course, t.day_of_week, to_char(t.start_time, 'HH24:MI') AS start_time,
            to_char(t.end_time, 'HH24:MI') AS end_time, t.teacher_id
       FROM timetable t LEFT JOIN courses c ON c.id = t.course_id
      WHERE c.name = ANY($1::text[]) OR t.external_key LIKE 'mock-%' OR t.teacher_id = ANY($2::varchar[])
      ORDER BY t.id`,
    [TEST_COURSE_NAMES, teacherIds],
  );
  const classIds = ids(classes);

  const { rows: courses } = await db.query(
    `SELECT c.id, c.name FROM courses c
      WHERE c.name = ANY($1::text[])
         OR NOT EXISTS (SELECT 1 FROM timetable t WHERE t.course_id = c.id AND NOT (t.id = ANY($2::int[])))
      ORDER BY c.name`,
    [TEST_COURSE_NAMES, classIds],
  );
  const { rows: loans } = await db.query(
    `SELECT id, item_unit_id, actual_return_date IS NULL AS open
       FROM reservations WHERE user_id = ANY($1::varchar[]) ORDER BY id`,
    [userIds],
  );
  const { rows: requests } = await db.query(
    `SELECT id, attachment_id FROM requests
      WHERE requester_id = ANY($1::varchar[]) OR chosen_teacher_id = ANY($2::varchar[])
         OR timetable_id = ANY($3::int[])`,
    [userIds, teacherIds, classIds],
  );
  const count = async (sql, params) => (await db.query(sql, params)).rows[0].n;
  return {
    users: ids(users),
    userIds,
    teacherIds,
    classes,
    courses,
    loans,
    requests,
    counts: {
      checkIns: await count(
        `SELECT COUNT(*)::int AS n FROM attendance WHERE user_id = ANY($1::varchar[]) OR timetable_id = ANY($2::int[])`,
        [userIds, classIds]),
      faces: await count('SELECT COUNT(*)::int AS n FROM user_faces WHERE user_id = ANY($1::varchar[])', [userIds]),
      enrolments: await count(
        `SELECT COUNT(*)::int AS n FROM timetable_user
          WHERE user_id = ANY($1::varchar[]) AND NOT (timetable_id = ANY($2::int[]))`, [userIds, classIds]),
      otherLoansInClasses: await count(
        `SELECT COUNT(*)::int AS n FROM reservations
          WHERE timetable_id = ANY($1::int[]) AND NOT (user_id = ANY($2::varchar[]))`, [classIds, userIds]),
    },
  };
};

// Removes everything in the plan in one transaction. -> { plan, files: { faces, pdfs, returnPhotos, borrowPhotos }, unitsFreed }
export const cleanTestData = async (pool) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const plan = await planCleanup(client);
    const userIds = plan.userIds;
    const classIds = ids(plan.classes);
    const loanIds = ids(plan.loans);
    const requestIds = ids(plan.requests);

    // File names, read before their rows go.
    const files = {
      faces: ids((await client.query(
        'SELECT file_name FROM user_faces WHERE user_id = ANY($1::varchar[])', [userIds])).rows, 'file_name'),
      returnPhotos: ids((await client.query(
        'SELECT file_name FROM return_photos WHERE reservation_id = ANY($1::int[])', [loanIds])).rows, 'file_name'),
      borrowPhotos: ids((await client.query(
        `SELECT photo_file FROM single_item_scans
          WHERE photo_file IS NOT NULL AND (user_id = ANY($1::varchar[]) OR reservation_id = ANY($2::int[]))
         UNION
         SELECT photo_file FROM kit_scans
          WHERE photo_file IS NOT NULL AND (user_id = ANY($1::varchar[]) OR reservation_id = ANY($2::int[]))`,
        [userIds, loanIds])).rows, 'photo_file'),
      pdfs: ids((await client.query(
        `SELECT id::text FROM request_attachments
          WHERE uploader_id = ANY($1::varchar[]) OR request_id = ANY($2::int[])
             OR id IN (SELECT attachment_id FROM requests WHERE id = ANY($2::int[]) AND attachment_id IS NOT NULL)`,
        [userIds, requestIds])).rows),
    };

    await client.query(
      'DELETE FROM single_item_scans WHERE user_id = ANY($1::varchar[]) OR reservation_id = ANY($2::int[])',
      [userIds, loanIds]);
    await client.query(
      'DELETE FROM kit_scans WHERE user_id = ANY($1::varchar[]) OR reservation_id = ANY($2::int[])',
      [userIds, loanIds]);
    const units = await client.query(
      `UPDATE item_units u SET status = 'Available'
        WHERE u.id IN (SELECT item_unit_id FROM reservations WHERE id = ANY($1::int[]))
          AND u.status IN ('Borrowed', 'Needs Checking')
          AND NOT EXISTS (SELECT 1 FROM reservations r
                           WHERE r.item_unit_id = u.id AND r.actual_return_date IS NULL
                             AND NOT (r.id = ANY($1::int[])))
       RETURNING u.id`,
      [loanIds]);
    await client.query('DELETE FROM reservations WHERE id = ANY($1::int[])', [loanIds]);
    // Real accounts' loans made in a removed class stay, without the class.
    await client.query('UPDATE reservations SET timetable_id = NULL WHERE timetable_id = ANY($1::int[])', [classIds]);
    await client.query('DELETE FROM request_attachments WHERE id::text = ANY($1::text[])', [files.pdfs]);
    await client.query('DELETE FROM requests WHERE id = ANY($1::int[])', [requestIds]);
    await client.query('DELETE FROM timetable WHERE id = ANY($1::int[])', [classIds]);
    await client.query('DELETE FROM timetable_user WHERE user_id = ANY($1::varchar[])', [userIds]);
    await client.query('DELETE FROM users WHERE id = ANY($1::varchar[]) AND created_by IS NULL', [userIds]);
    await client.query('DELETE FROM courses WHERE id = ANY($1::int[])', [ids(plan.courses)]);
    await client.query('COMMIT');
    return { plan, files, unitsFreed: units.rowCount };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const removeFiles = (dir, names) => {
  let removed = 0;
  for (const name of names) {
    const file = path.join(dir, path.basename(name));
    try { fs.unlinkSync(file); removed += 1; } catch { /* already gone */ }
  }
  return removed;
};

export const describePlan = (plan) => {
  const lines = [];
  lines.push(`Accounts (${plan.users.length}): ${plan.users.join(', ') || 'none'}`);
  lines.push(`Classes (${plan.classes.length}):`);
  for (const c of plan.classes)
    lines.push(`  #${c.id} ${c.course ?? '(no course)'}, ${DAYS[c.day_of_week]} ${c.start_time}-${c.end_time}, `
      + `teacher ${c.teacher_id ?? 'none'}`);
  lines.push(`Courses (${plan.courses.length}): ${plan.courses.map((c) => c.name).join(', ') || 'none'}`);
  const open = plan.loans.filter((l) => l.open).length;
  lines.push(`Loans of these accounts: ${plan.loans.length} (${open} not returned yet)`);
  lines.push(`Requests: ${plan.requests.length}; check-ins: ${plan.counts.checkIns}; `
    + `registered faces: ${plan.counts.faces}`);
  if (plan.counts.enrolments)
    lines.push(`Taken off ${plan.counts.enrolments} place(s) in classes that stay`);
  if (plan.counts.otherLoansInClasses)
    lines.push(`${plan.counts.otherLoansInClasses} loan(s) of real accounts made in these classes stay (class link removed)`);
  return lines;
};

const main = async () => {
  const args = process.argv.slice(2);
  const dbName = process.env.DB_NAME;
  const { pool } = await import('../config/db.js');
  try {
    if (!args.includes('--yes')) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        const plan = await planCleanup(client);
        await client.query('ROLLBACK');
        console.log(`Test data in "${dbName}" that would be removed:\n`);
        for (const line of describePlan(plan)) console.log(`  ${line}`);
        console.log('\nNothing changed. Stop the backend and Python service, then run:');
        console.log('  npm run clean:test-data -- --yes');
      } finally {
        client.release();
      }
      return;
    }
    if (!args.includes('--no-backup')) {
      const { backup } = await import('./resetDemo.js');
      const file = backup(dbName, 'clean');
      console.log(`Backup: ${file}`);
      console.log(`  restore with: pg_restore --clean --if-exists -d ${dbName} "${file}"`);
    }
    const { faceStorageDir } = await import('../services/faceStorage.js');
    const { requestFilesDir } = await import('../services/requestFiles.js');
    const { returnPhotoDir } = await import('../services/returnPhotos.js');
    const { checkoutPhotoDir } = await import('../services/checkoutPhotos.js');
    const { plan, files, unitsFreed } = await cleanTestData(pool);
    console.log('Removed:');
    for (const line of describePlan(plan)) console.log(`  ${line}`);
    console.log(`Units set back to Available: ${unitsFreed}`);
    const faces = removeFiles(faceStorageDir(), files.faces);
    const pdfs = removeFiles(requestFilesDir(), files.pdfs.map((id) => `${id}.pdf`));
    const returns = removeFiles(returnPhotoDir(), files.returnPhotos);
    const borrows = removeFiles(checkoutPhotoDir(), files.borrowPhotos);
    console.log(`Deleted files: ${faces} face image(s), ${pdfs} request PDF(s), `
      + `${borrows} borrow photo(s), ${returns} return photo(s)`);
    console.log('\nNext: start the Python service and the backend again (start-demo.ps1).');
  } finally {
    await pool.end();
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
