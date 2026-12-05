// Photos of items being borrowed, so the admin can compare them with the return
// photos (see returnPhotos.js) on the Returns to check page.
// Only a checkout scan that passed (and is kept as a scan row) gets one: its frame is
// saved before the row is written and the row keeps the file name (photo_file).
// Files are <uuid>.jpg in CHECKOUT_PHOTO_DIR (default backend/storage/checkout_photos),
// git-ignored, served only through the admin endpoint, and deleted with an unused scan.
import crypto from 'crypto';
import fs     from 'fs';
import path   from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { normalizeJpegB64 } from './scanModelClient.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;
const SCAN_TABLES = { single: 'single_item_scans', kit: 'kit_scans' };

export const checkoutPhotoDir = () =>
  path.resolve(BACKEND_DIR, process.env.CHECKOUT_PHOTO_DIR || 'storage/checkout_photos');

const filePath = (fileName) => {
  if (!FILE_NAME.test(fileName ?? '')) throw new AppError('Photo not found', 404);
  return path.join(checkoutPhotoDir(), fileName);
};

// -> the new file's name, to store on the scan row
export const writeCheckoutPhoto = async (imageB64) => {
  const image = Buffer.from(normalizeJpegB64(imageB64), 'base64');
  await fs.promises.mkdir(checkoutPhotoDir(), { recursive: true });
  const fileName = `${crypto.randomUUID()}.jpg`;
  await fs.promises.writeFile(filePath(fileName), image, { flag: 'wx' });
  return fileName;
};

export const removeCheckoutPhotos = async (fileNames) => {
  for (const name of fileNames) {
    if (!name) continue;
    try { await fs.promises.unlink(filePath(name)); }
    catch (error) { if (error.code !== 'ENOENT' && error.status !== 404) throw error; }
  }
};

// kind: 'single' | 'kit'; scanId: the checkout scan's id (from GET /pending-returns)
export const readCheckoutPhoto = async (kind, scanId) => {
  const table = SCAN_TABLES[kind];
  const id = Number(scanId);
  if (!table || !Number.isInteger(id) || id < 1) throw new AppError('Photo not found', 404);
  const { rows } = await pool.query(
    `SELECT photo_file FROM ${table} WHERE id = $1 AND purpose = 'checkout' AND photo_file IS NOT NULL`,
    [id],
  );
  if (!rows[0]) throw new AppError('Photo not found', 404);
  try { return await fs.promises.readFile(filePath(rows[0].photo_file)); }
  catch { throw new AppError('Photo file is missing', 404); }
};
