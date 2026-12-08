// Face images on disk. Files live in FACE_STORAGE_DIR (default backend/storage/faces),
// which is git-ignored and never served statically. Names are server-generated
// UUIDs; user_faces maps users to their file. Temporary captures go in tmp/.
import crypto from 'crypto';
import fs     from 'fs';
import path   from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { postFace } from './faceClient.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

export const faceStorageDir = () =>
  path.resolve(BACKEND_DIR, process.env.FACE_STORAGE_DIR || 'storage/faces');
const tmpDir = () => path.join(faceStorageDir(), 'tmp');

const ensureDirs = async () => {
  await fs.promises.mkdir(tmpDir(), { recursive: true });
};

const unlinkQuietly = async (file) => {
  try { await fs.promises.unlink(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
};

// Resolves a stored name to its path, refusing anything that is not one of ours.
export const faceFilePath = (fileName) => {
  if (!FILE_NAME.test(fileName)) throw new Error(`invalid face file name: ${fileName}`);
  return path.join(faceStorageDir(), fileName);
};

export const saveTempCapture = async (buffer) => {
  await ensureDirs();
  const file = path.join(tmpDir(), `${crypto.randomUUID()}.jpg`);
  await fs.promises.writeFile(file, buffer, { flag: 'wx' });
  return file;
};

export const discardTempCapture = (file) => unlinkQuietly(file);

export const getUserFace = async (userId) => {
  const { rows } = await pool.query('SELECT file_name FROM user_faces WHERE user_id = $1', [userId]);
  return rows[0] ? { fileName: rows[0].file_name, path: faceFilePath(rows[0].file_name) } : null;
};

export const hasUserFace = async (userId) => (await getUserFace(userId)) !== null;

// Moves a temp capture into place as the user's face (replacing an older one).
// replace: false refuses if the user already has a face (409) instead of swapping it.
export const storeUserFace = async (userId, tempFile, { replace = true } = {}) => {
  await ensureDirs();
  const fileName = `${crypto.randomUUID()}.jpg`;
  const dest = faceFilePath(fileName);
  await fs.promises.rename(tempFile, dest);
  let previous = null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT file_name FROM user_faces WHERE user_id = $1 FOR UPDATE', [userId],
    );
    previous = rows[0]?.file_name ?? null;
    if (previous && !replace)
      throw new AppError('A face is already registered for this id. Ask the lab admin to clear it first.', 409);
    await client.query(
      `INSERT INTO user_faces (user_id, file_name) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET file_name = EXCLUDED.file_name, created_at = NOW()`,
      [userId, fileName],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    await unlinkQuietly(dest);
    throw error;
  } finally {
    client.release();
  }
  if (previous) await unlinkQuietly(faceFilePath(previous));
  return fileName;
};

// Call when an account is deleted (or a face is revoked).
export const deleteUserFaces = async (userId) => {
  const { rows } = await pool.query(
    'DELETE FROM user_faces WHERE user_id = $1 RETURNING file_name', [userId],
  );
  await removeFaceFiles(rows.map((row) => row.file_name));
  return rows.length;
};

// Files (and face-index entries) of user_faces rows already deleted.
export const removeFaceFiles = async (fileNames) => {
  for (const fileName of fileNames) {
    await unlinkQuietly(faceFilePath(fileName));
    // Best effort: the face service also drops files it no longer finds at restart.
    await postFace('/face/index/remove', { reference_file: fileName }).catch(() => {});
  }
};

// Removes files with no user_faces row (e.g. the account was deleted in SQL) and
// temp captures older than an hour. Run at startup.
export const pruneOrphanFaceFiles = async () => {
  await ensureDirs();
  const { rows } = await pool.query('SELECT file_name FROM user_faces');
  const known = new Set(rows.map((row) => row.file_name));
  let removed = 0;
  for (const name of await fs.promises.readdir(faceStorageDir())) {
    if (FILE_NAME.test(name) && !known.has(name)) {
      await unlinkQuietly(path.join(faceStorageDir(), name));
      removed += 1;
    }
  }
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const name of await fs.promises.readdir(tmpDir())) {
    const file = path.join(tmpDir(), name);
    const stat = await fs.promises.stat(file);
    if (stat.mtimeMs < cutoff) { await unlinkQuietly(file); removed += 1; }
  }
  return removed;
};
