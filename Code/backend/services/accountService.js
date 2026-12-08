// Accounts on the admin web: everyone from the directory, plus accounts the admin
// creates for students and teachers who are not in it.
//
// A new account can be given a password, or left without one: then, like a
// directory account, the first login sets it. A new student can be put straight
// into classes (the directory sync never removes them, see classSync.js); a new
// teacher is picked as a class's teacher on the Classes page.
import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { getMockUser, getMockUsers } from './mockDirectory.js';
import { classLabel } from './enrolmentService.js';
import { notify } from './notifications.js';
import { removeFaceFiles } from './faceStorage.js';
import { removeReturnPhotoFiles } from './returnPhotos.js';
import { removeCheckoutPhotos } from './checkoutPhotos.js';
import { removePdfFiles } from './requestFiles.js';
import { endUserSessions } from '../config/session.js';

const ID_PATTERN = /^[A-Za-z0-9._-]{2,32}$/;
const ROLES = new Set(['student', 'teacher']);
const MIN_PASSWORD = 4;
const NO_PASSWORD_YET = ''; // as in AuthService: the first login sets it

// -> [{ id, role, source: 'directory' | 'admin', has_account, has_password, has_face,
//       class_count, created_by }]  directory first, then admin-made, by id
export const listAccounts = async () => {
  const { rows } = await pool.query(
    `SELECT u.id, r.name AS role, u.created_by, u.password_hash <> '' AS has_password,
            EXISTS (SELECT 1 FROM user_faces f WHERE f.user_id = u.id) AS has_face
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name IN ('student', 'teacher')`,
  );
  const { rows: enrolled } = await pool.query(
    `SELECT user_id, COUNT(*)::int AS n FROM timetable_user GROUP BY user_id
     UNION ALL
     SELECT teacher_id, COUNT(*)::int FROM timetable WHERE teacher_id IS NOT NULL GROUP BY teacher_id`,
  );
  const classCount = new Map();
  for (const row of enrolled) classCount.set(row.user_id, (classCount.get(row.user_id) ?? 0) + row.n);
  const byId = new Map(rows.map((row) => [row.id, row]));

  const view = (id, role, source) => {
    const row = byId.get(id);
    return {
      id, role, source,
      has_account: Boolean(row),
      has_password: Boolean(row?.has_password),
      has_face: Boolean(row?.has_face),
      class_count: classCount.get(id) ?? 0,
      created_by: row?.created_by ?? null,
    };
  };
  const directory = (await getMockUsers()).filter((u) => ROLES.has(u.role));
  const inDirectory = new Set(directory.map((u) => u.id));
  const made = rows
    .filter((row) => row.created_by && !inDirectory.has(row.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  return [
    ...directory.map((u) => view(u.id, u.role, 'directory')),
    ...made.map((row) => view(row.id, row.role, 'admin')),
  ];
};

// { id, role: 'student' | 'teacher', password?, class_ids?: [timetable id] } -> account
export const createAccount = async (admin, body = {}) => {
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!ID_PATTERN.test(id))
    throw new AppError('The id must be 2-32 letters, digits, dots, dashes or underscores', 400);
  const role = body.role;
  if (!ROLES.has(role)) throw new AppError('role must be student or teacher', 400);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password && password.length < MIN_PASSWORD)
    throw new AppError(`The password needs at least ${MIN_PASSWORD} characters (or leave it empty)`, 400);
  const classIds = Array.isArray(body.class_ids) ? [...new Set(body.class_ids.map(Number))] : [];
  if (classIds.some((n) => !Number.isInteger(n) || n <= 0)) throw new AppError('class_ids must be class ids', 400);
  if (classIds.length && role !== 'student')
    throw new AppError('Only students are enrolled here; pick a teacher on the Classes page', 400);

  if (await getMockUser(id)) throw new AppError('That id is already in the school directory', 409, 'taken');
  const passwordHash = password ? await bcrypt.hash(password, 10) : NO_PASSWORD_YET;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `INSERT INTO users (id, password_hash, role_id, created_by)
       VALUES ($1, $2, (SELECT id FROM roles WHERE name = $3), $4)
       ON CONFLICT (id) DO NOTHING`,
      [id, passwordHash, role, admin.id],
    );
    if (!rowCount) throw new AppError('That id already has an account', 409, 'taken');
    if (classIds.length) {
      const { rows: found } = await client.query(
        `SELECT t.id, t.day_of_week, t.start_time, t.end_time, t.teacher_id, c.name AS course_name
           FROM timetable t JOIN courses c ON c.id = t.course_id
          WHERE t.id = ANY($1::int[]) ORDER BY t.day_of_week, t.start_time`,
        [classIds],
      );
      if (found.length !== classIds.length) throw new AppError('One of the classes does not exist', 400);
      // Two sessions at the same time (e.g. two sessions of one course): only one can be attended.
      for (let i = 1; i < found.length; i++) {
        const [a, b] = [found[i - 1], found[i]];
        if (a.day_of_week === b.day_of_week && a.start_time < b.end_time && b.start_time < a.end_time)
          throw new AppError(`${classLabel(a)} and ${classLabel(b)} are at the same time: pick one`, 409);
      }
      await client.query(
        `INSERT INTO timetable_user (timetable_id, user_id, added_by_admin)
         SELECT unnest($1::int[]), $2, TRUE ON CONFLICT DO NOTHING`,
        [classIds, id],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return (await listAccounts()).find((a) => a.id === id);
};

// A new password for a student or teacher who has an account (a directory person
// who never logged in has none yet: their first login sets it).
export const resetAccountPassword = async (rawId, password) => {
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (typeof password !== 'string' || password.length < MIN_PASSWORD)
    throw new AppError(`The password needs at least ${MIN_PASSWORD} characters`, 400);
  const hash = await bcrypt.hash(password, 10);
  const { rowCount } = await pool.query(
    `UPDATE users u SET password_hash = $2
       FROM roles r
      WHERE u.id = $1 AND r.id = u.role_id AND r.name = ANY($3::text[])`,
    [id, hash, [...ROLES]],
  );
  if (!rowCount)
    throw new AppError(`${id} has no account yet: the first login sets the password`, 404);
  return { id };
};

// Deletes a student or teacher account and everything that is theirs: loans (with
// their scans and photos), requests and PDFs, face, check-ins, notifications,
// watches, class places. Refused while they still have an item out.
// A teacher's classes stay, with no teacher; requests still waiting for that
// teacher's approval are cancelled and the requester is told.
// A directory person gets a new, empty account if they log in again; an
// admin-made account is gone for good.
export const deleteAccount = async (rawId) => {
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  const client = await pool.connect();
  let files;
  let cancelled = 0;
  let classesFreed = 0;
  let loansDeleted = 0;
  try {
    await client.query('BEGIN');
    const { rows: [user] } = await client.query(
      `SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id
        WHERE u.id = $1 FOR UPDATE OF u`,
      [id],
    );
    if (!user) throw new AppError(`${id} has no account`, 404);
    if (!ROLES.has(user.role)) throw new AppError('Only student and teacher accounts can be deleted here', 403);

    const { rows: [{ open }] } = await client.query(
      'SELECT COUNT(*)::int AS open FROM reservations WHERE user_id = $1 AND actual_return_date IS NULL',
      [id],
    );
    if (open) throw new AppError(
      `${id} still has ${open} item${open === 1 ? '' : 's'} out: return ${open === 1 ? 'it' : 'them'} first`,
      409, 'has_loans');

    const loanIds = (await client.query('SELECT id FROM reservations WHERE user_id = $1', [id]))
      .rows.map((row) => row.id);
    const list = async (sql, params) => (await client.query(sql, params)).rows.map((row) => row.f);
    files = {
      faces: await list('SELECT file_name AS f FROM user_faces WHERE user_id = $1', [id]),
      returnPhotos: await list('SELECT file_name AS f FROM return_photos WHERE reservation_id = ANY($1::int[])', [loanIds]),
      scanPhotos: await list(
        `SELECT photo_file AS f FROM single_item_scans
          WHERE photo_file IS NOT NULL AND (user_id = $1 OR reservation_id = ANY($2::int[]))
         UNION
         SELECT photo_file FROM kit_scans
          WHERE photo_file IS NOT NULL AND (user_id = $1 OR reservation_id = ANY($2::int[]))`,
        [id, loanIds]),
      pdfs: await list('SELECT id::text AS f FROM request_attachments WHERE uploader_id = $1', [id]),
    };

    if (user.role === 'teacher') {
      // Requests waiting on this teacher's step can never be decided now.
      const { rows: stuck } = await client.query(
        `UPDATE requests r SET status = 'cancelled', decided_at = NOW()
          WHERE r.status = 'pending' AND r.requester_id <> $1
            AND EXISTS (SELECT 1 FROM request_approvals ra
                         WHERE ra.request_id = r.id AND ra.approver_role = 'teacher'
                           AND ra.approver_id = $1 AND ra.status = 'pending')
         RETURNING r.id, r.requester_id`,
        [id],
      );
      for (const row of stuck)
        await notify(client, [row.requester_id], {
          type: 'request_denied',
          title: 'Request cancelled',
          body: `The teacher who had to approve it (${id}) no longer has an account. Send a new request if you still need it.`,
          data: { request_id: row.id },
        });
      cancelled = stuck.length;
      classesFreed = (await client.query('UPDATE timetable SET teacher_id = NULL WHERE teacher_id = $1', [id])).rowCount;
    }

    await client.query(
      'DELETE FROM single_item_scans WHERE user_id = $1 OR reservation_id = ANY($2::int[])', [id, loanIds]);
    await client.query(
      'DELETE FROM kit_scans WHERE user_id = $1 OR reservation_id = ANY($2::int[])', [id, loanIds]);
    loansDeleted = (await client.query('DELETE FROM reservations WHERE id = ANY($1::int[])', [loanIds])).rowCount;
    await client.query('DELETE FROM timetable_user WHERE user_id = $1', [id]);
    // The rest (requests, PDFs, face, check-ins, notifications, watches, windows) cascades.
    await client.query('DELETE FROM users WHERE id = $1', [id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  // Files only once the rows are gone for sure.
  await removeFaceFiles(files.faces);
  await removeReturnPhotoFiles(files.returnPhotos);
  await removeCheckoutPhotos(files.scanPhotos);
  await removePdfFiles(files.pdfs);
  const sessionsEnded = await endUserSessions(id);
  return {
    id, loans_deleted: loansDeleted, requests_cancelled: cancelled,
    classes_without_teacher: classesFreed, sessions_ended: sessionsEnded,
  };
};
