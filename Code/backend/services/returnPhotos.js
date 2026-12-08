// Photos of items being returned, so the admin can see what came back.
// Every return-scan frame is saved before the item model runs (so a return made while
// the model is down still has one): preview frames replace the loan's single 'latest'
// photo; official frames are kept, the newest OFFICIAL_KEEP per loan.
// Files are <uuid>.jpg in RETURN_PHOTO_DIR (default backend/storage/return_photos),
// git-ignored and served only through the admin endpoint.
import crypto from 'crypto';
import fs     from 'fs';
import path   from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { normalizeJpegB64 } from './scanModelClient.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;
const OFFICIAL_KEEP = 3;

export const returnPhotoDir = () =>
  path.resolve(BACKEND_DIR, process.env.RETURN_PHOTO_DIR || 'storage/return_photos');

const filePath = (fileName) => {
  if (!FILE_NAME.test(fileName)) throw new AppError('Photo not found', 404);
  return path.join(returnPhotoDir(), fileName);
};

const unlinkQuietly = async (file) => {
  try { await fs.promises.unlink(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
};

export const saveReturnPhoto = async (reservationId, imageB64, { official }) => {
  const image = Buffer.from(normalizeJpegB64(imageB64), 'base64');
  await fs.promises.mkdir(returnPhotoDir(), { recursive: true });
  const fileName = `${crypto.randomUUID()}.jpg`;
  await fs.promises.writeFile(filePath(fileName), image, { flag: 'wx' });

  const client = await pool.connect();
  let dropped = [];
  try {
    await client.query('BEGIN');
    if (official) {
      await client.query(
        `INSERT INTO return_photos (reservation_id, kind, file_name) VALUES ($1, 'official', $2)`,
        [reservationId, fileName],
      );
      ({ rows: dropped } = await client.query(
        `DELETE FROM return_photos WHERE id IN (
           SELECT id FROM return_photos WHERE reservation_id = $1 AND kind = 'official'
            ORDER BY taken_at DESC, id DESC OFFSET ${OFFICIAL_KEEP})
         RETURNING file_name`,
        [reservationId],
      ));
    } else {
      ({ rows: dropped } = await client.query(
        `DELETE FROM return_photos WHERE reservation_id = $1 AND kind = 'latest' RETURNING file_name`,
        [reservationId],
      ));
      await client.query(
        `INSERT INTO return_photos (reservation_id, kind, file_name) VALUES ($1, 'latest', $2)`,
        [reservationId, fileName],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    await unlinkQuietly(filePath(fileName));
    throw error;
  } finally {
    client.release();
  }
  for (const row of dropped) await unlinkQuietly(filePath(row.file_name));
};

// Files of return_photos rows already deleted.
export const removeReturnPhotoFiles = async (fileNames) => {
  for (const name of fileNames) await unlinkQuietly(filePath(name));
};

export const hasReturnPhoto = async (db, reservationId) => {
  const { rows } = await db.query('SELECT 1 FROM return_photos WHERE reservation_id = $1 LIMIT 1', [reservationId]);
  return rows.length > 0;
};

export const readReturnPhoto = async (photoId) => {
  const id = Number(photoId);
  if (!Number.isInteger(id) || id < 1) throw new AppError('Photo not found', 404);
  const { rows } = await pool.query('SELECT file_name FROM return_photos WHERE id = $1', [id]);
  if (!rows[0]) throw new AppError('Photo not found', 404);
  try { return await fs.promises.readFile(filePath(rows[0].file_name)); }
  catch { throw new AppError('Photo file is missing', 404); }
};
