import bcrypt from 'bcrypt';
import fs from 'fs';
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { getUserByUserId, createUser } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { getMockUser } from './mockDirectory.js';
import { postFace, requireGoodFace } from './faceClient.js';
import { saveTempCapture, discardTempCapture, hasUserFace, storeUserFace } from './faceStorage.js';

const SALT_ROUNDS = 10;
const BORROWER_ROLES = new Set(['student', 'teacher']);
// An account created at face registration, before its owner ever logged in. The
// first login sets the password, exactly like an account created at first login.
const NO_PASSWORD_YET = '';

export const loginUserService = async (id, password) => {
  let user = await getUserByUserId(id);

  if (!user) {
    const known = await getMockUser(id);
    if (!known) throw new AppError('Account does not exist or wrong password', 401);
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    user = await createUser(known.id, hash, known.role);
  } else if (user.password_hash === NO_PASSWORD_YET) {
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    await pool.query(
      'UPDATE users SET password_hash = $2 WHERE id = $1 AND password_hash = $3',
      [user.id, hash, NO_PASSWORD_YET],
    );
  } else {
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) throw new AppError('Account does not exist or wrong password', 401);
  }

  return { id: user.id, role: user.role };
};

// ── Face registration (kiosk tablet, X-Kiosk-Key) ────────────────────────────
// Anyone who can borrow (a directory student or teacher) can be registered.
// An existing face is never replaced here: the lab admin clears it first.
const faceImages = new Map();
const MAX_FACE_IMAGE_BYTES = 8 * 1024 * 1024;

const saveImage = async (dataUrl) => {
  const match = typeof dataUrl === 'string'
    && /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new AppError('Face capture must be a JPEG, PNG or WebP image', 400);
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) throw new AppError('Face capture is empty', 400);
  if (buffer.length > MAX_FACE_IMAGE_BYTES) throw new AppError('Face capture is too large', 413);
  return saveTempCapture(buffer);
};

// Remove expired temp files; always clean up map entry even if file is already gone
const cleanup = async () => {
  const now = Date.now();
  for (const [key, entry] of faceImages) {
    if (entry.expiresAt < now) {
      await discardTempCapture(entry.imagePath);
      faceImages.delete(key);
    }
  }
};

const ALREADY_REGISTERED =
  'A face is already registered for this id. Ask the lab admin to clear it before registering again.';

// Is this id someone we may register a face for?
export const checkStudentForFaceScan = async (id, mode) => {
  if (mode !== 'face-registration')
    throw new AppError('Attendance check-in now uses the attendance kiosk', 400);
  const cleanId = String(id).trim();
  // Directory people, plus accounts the lab admin created on the Students page.
  const known = (await getMockUser(cleanId)) ?? (await getUserByUserId(cleanId));
  if (!known || !BORROWER_ROLES.has(known.role))
    throw new AppError('No student or teacher with that id', 404);
  if (await hasUserFace(known.id)) throw new AppError(ALREADY_REGISTERED, 409);
  return { id: known.id, role: known.role };
};

export const captureFace = async (dataUrl) => {
  await cleanup();
  const imagePath = await saveImage(dataUrl);
  const token = crypto.randomUUID();
  faceImages.set(token, { imagePath, expiresAt: Date.now() + 2 * 60 * 1000 });
  return token;
};

const ensureAccount = async ({ id, role }) => {
  if (await getUserByUserId(id)) return;
  await pool.query(
    `INSERT INTO users (id, password_hash, role_id)
     VALUES ($1, $2, (SELECT id FROM roles WHERE name = $3))
     ON CONFLICT (id) DO NOTHING`,
    [id, NO_PASSWORD_YET, role],
  );
};

// Returns { indexed }: false if the face service could not add it to its index
// right now (it will be picked up when that service restarts).
export const consumeTokenForFaceRegistration = async (id, token) => {
  await cleanup();
  const entry = faceImages.get(token);
  if (!entry) throw new AppError('Invalid or expired face token', 400);

  const discard = async () => {
    await discardTempCapture(entry.imagePath);
    faceImages.delete(token);
  };

  const person = await checkStudentForFaceScan(id, 'face-registration').catch(async (error) => {
    await discard();
    throw error;
  });

  // Exactly one real face of a usable size, or the capture is discarded.
  try {
    const imageB64 = (await fs.promises.readFile(entry.imagePath)).toString('base64');
    await requireGoodFace(imageB64);
  } catch (error) {
    if (error.statusCode === 422) await discard();
    throw error;
  }

  await ensureAccount(person);
  // Stored under a server-generated name and recorded in user_faces.
  const fileName = await storeUserFace(person.id, entry.imagePath, { replace: false });
  faceImages.delete(token);

  try {
    await postFace('/face/index/add', { reference_file: fileName });
    return { indexed: true };
  } catch (error) {
    console.error(`[FaceRegistration] index add failed for ${person.id}:`, error.message);
    return { indexed: false };
  }
};
