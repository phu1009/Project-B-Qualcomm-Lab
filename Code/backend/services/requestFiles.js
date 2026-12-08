// PDFs attached to requests (the literature review of a personal borrow request).
// Stored as <uuid>.pdf in REQUEST_FILES_DIR (default backend/storage/request_files),
// git-ignored and never served statically; downloads go through an authorised
// endpoint as attachments. The uploaded name is kept for display only.
import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PDF_MAGIC = Buffer.from('%PDF-');
const MIN_MB = 5;
const MAX_MB = 10;

export const requestFilesDir = () =>
  path.resolve(BACKEND_DIR, process.env.REQUEST_FILES_DIR || 'storage/request_files');

// REQUEST_PDF_MAX_MB, kept within 5–10 MB (default 10).
export const pdfMaxMb = () => {
  const value = Number(process.env.REQUEST_PDF_MAX_MB ?? MAX_MB);
  if (!Number.isFinite(value)) return MAX_MB;
  return Math.min(MAX_MB, Math.max(MIN_MB, value));
};
export const pdfMaxBytes = () => Math.floor(pdfMaxMb() * 1024 * 1024);

const filePath = (id) => {
  if (!UUID.test(id)) throw new AppError('Attachment not found', 404);
  return path.join(requestFilesDir(), `${id}.pdf`);
};

const cleanName = (name) => {
  if (typeof name !== 'string') return null;
  const base = name.split(/[\\/]/).pop().replace(/[^\w .()-]/g, '').trim().slice(0, 120);
  return base || null;
};

export const savePdf = async (uploaderId, buffer, originalName) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0)
    throw new AppError('Upload a PDF file (Content-Type: application/pdf)', 400);
  if (buffer.length > pdfMaxBytes())
    throw new AppError(`The PDF is too large (max ${pdfMaxMb()} MB)`, 413);
  if (!buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC))
    throw new AppError('That file is not a PDF', 400);
  await fs.promises.mkdir(requestFilesDir(), { recursive: true });
  const { rows } = await pool.query(
    `INSERT INTO request_attachments (uploader_id, size_bytes, original_name)
     VALUES ($1, $2, $3) RETURNING id, size_bytes, original_name, created_at`,
    [uploaderId, buffer.length, cleanName(originalName)],
  );
  try {
    await fs.promises.writeFile(filePath(rows[0].id), buffer, { flag: 'wx' });
  } catch (error) {
    await pool.query('DELETE FROM request_attachments WHERE id = $1', [rows[0].id]);
    throw error;
  }
  return rows[0];
};

export const readPdf = async (id) => {
  try { return await fs.promises.readFile(filePath(id)); }
  catch { throw new AppError('Attachment file is missing', 404); }
};

// Uploads never attached to a request, older than a day: row and file. Startup.
export const pruneUnattachedPdfs = async () => {
  const { rows } = await pool.query(
    `DELETE FROM request_attachments
      WHERE request_id IS NULL AND created_at < NOW() - INTERVAL '1 day'
      RETURNING id`,
  );
  for (const { id } of rows) {
    try { await fs.promises.unlink(filePath(id)); } catch { /* already gone */ }
  }
  return rows.length;
};

// Files of request_attachments rows already deleted.
export const removePdfFiles = async (ids) => {
  for (const id of ids) {
    try { await fs.promises.unlink(filePath(id)); } catch { /* already gone */ }
  }
};
