// Clears demo activity so a rehearsal starts fresh; keeps the setup data.
//
//   npm run reset:demo -- --yes              back up, then reset
//   npm run reset:demo -- --yes --no-backup  reset without a backup
//
// Stop the backend and the Python service first, and start them again afterwards
// (the Python face index and the login sessions live in memory).
//
// Cleared: loans and scans, requests and permissions, notifications, watches,
//   attendance and kiosk events, feedback, registered faces (rows and image files),
//   uploaded request PDFs, borrow and return photos, and every non-admin user (they are created again on
//   their next login, with the password typed then), except accounts the admin
//   created on the Accounts page (kept, with their password and classes).
// Reset:   units marked Borrowed or Needs Checking go back to Available (Broken stays).
// Kept:    roles, admin accounts, items, units and their QR links, kit types, labs,
//   courses, course items, classes and class lists, schema_migrations.
// Then run npm run seed:demo for a class starting now.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs   from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pgBin, pgEnv } from './pgTools.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ACTIVITY_TABLES = [
  'attendance_tokens', 'kiosk_events', 'attendance', 'item_watches',
  'request_approvals', 'request_attachments', 'requests',
  'kit_scans', 'single_item_scans', 'return_photos', 'reservations', 'borrow_permissions',
  'notifications', 'feedback', 'user_faces',
];

// One transaction: either everything is reset or nothing is.
export const resetDemoData = async (pool) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const counts = {};
    for (const t of ACTIVITY_TABLES)
      counts[t] = (await client.query(`SELECT COUNT(*)::int AS n FROM ${t}`)).rows[0].n;
    // No CASCADE: if a table outside this list ever references these, this fails
    // instead of silently emptying it.
    await client.query(`TRUNCATE ${ACTIVITY_TABLES.join(', ')} RESTART IDENTITY`);
    const users = await client.query(
      `DELETE FROM users u
        WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = u.role_id AND r.name = 'admin')
          AND u.created_by IS NULL
       RETURNING id`);
    const units = await client.query(
      `UPDATE item_units SET status = 'Available'
        WHERE status IN ('Borrowed', 'Needs Checking') RETURNING id`);
    await client.query('COMMIT');
    return { counts, deletedUsers: users.rows.map((r) => r.id).sort(), unitsFreed: units.rowCount };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Deletes the files in a storage folder (not the folder itself); returns how many.
export const emptyDir = (dir) => {
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    fs.unlinkSync(path.join(dir, entry.name));
    removed += 1;
  }
  return removed;
};

export const backup = (dbName, label = 'reset') => {
  const dir = path.join(ROOT, 'database', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const file = path.join(dir, `${dbName}_before_${label}_${stamp}.dump`);
  execFileSync(pgBin('pg_dump'), ['--format=custom', '--file', file, dbName], { env: pgEnv(), stdio: 'inherit' });
  return file;
};

const main = async () => {
  const args = process.argv.slice(2);
  const dbName = process.env.DB_NAME;
  if (!args.includes('--yes')) {
    console.log(`This clears all loans, requests, attendance, faces and non-admin users in "${dbName}".`);
    console.log('Items, units, QR links, labs, classes and admin accounts are kept.');
    console.log('Stop the backend and Python service, then run: npm run reset:demo -- --yes');
    return;
  }
  if (!args.includes('--no-backup')) {
    const file = backup(dbName);
    console.log(`Backup: ${path.relative(ROOT, file)}`);
    console.log(`  restore with: pg_restore --clean --if-exists -d ${dbName} "${file}"`);
  }

  const { pool } = await import('../config/db.js');
  const { faceStorageDir } = await import('../services/faceStorage.js');
  const { requestFilesDir } = await import('../services/requestFiles.js');
  const { returnPhotoDir } = await import('../services/returnPhotos.js');
  const { checkoutPhotoDir } = await import('../services/checkoutPhotos.js');
  try {
    const result = await resetDemoData(pool);
    const faces = emptyDir(faceStorageDir());
    const pdfs = emptyDir(requestFilesDir());
    const photos = emptyDir(returnPhotoDir());
    const borrowPhotos = emptyDir(checkoutPhotoDir());
    const cleared = Object.entries(result.counts).filter(([, n]) => n > 0).map(([t, n]) => `${t} ${n}`);
    console.log(`Cleared rows: ${cleared.length ? cleared.join(', ') : 'none (already empty)'}`);
    console.log(`Deleted users: ${result.deletedUsers.join(', ') || 'none'}`);
    console.log(`Units set back to Available: ${result.unitsFreed}`);
    console.log(`Deleted files: ${faces} face image(s), ${pdfs} request PDF(s), ${borrowPhotos} borrow photo(s), ${photos} return photo(s)`);
    console.log('\nNext: npm run seed:demo, then start the Python service and the backend.');
  } finally {
    await pool.end();
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
