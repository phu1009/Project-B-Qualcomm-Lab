// Liveness challenges for the kiosk tablet (attendance and face registration).
//
// The server picks the order of the poses (straight, left, right, shuffled), so a
// pre-recorded video does not know what to do. A challenge is used once and
// expires after CHALLENGE_SECONDS. The tablet sends one frame per pose; the Python
// face service checks the poses, that every frame is real, and that it is one person.
// FACE_LIVENESS=false asks for a single straight frame instead.
import crypto from 'crypto';
import { AppError } from '../utils/AppError.js';

const CHALLENGE_SECONDS = 60;
const MAX_OPEN = 500; // memory cap against a runaway client
const MAX_FRAME_B64 = Math.ceil((8 * 1024 * 1024 * 4) / 3); // 8 MB image
const challenges = new Map(); // id -> { poses, expiresAt }

export const livenessEnabled = () => (process.env.FACE_LIVENESS ?? 'true').toLowerCase() !== 'false';

const shuffled = (items) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const prune = () => {
  const now = Date.now();
  for (const [id, entry] of challenges) if (entry.expiresAt <= now) challenges.delete(id);
  while (challenges.size >= MAX_OPEN) challenges.delete(challenges.keys().next().value);
};

export const createChallenge = () => {
  prune();
  const poses = livenessEnabled() ? shuffled(['straight', 'left', 'right']) : ['straight'];
  const id = crypto.randomUUID();
  challenges.set(id, { poses, expiresAt: Date.now() + CHALLENGE_SECONDS * 1000 });
  // yaw_flip mirrors the face service's FACE_YAW_FLIP (same backend/.env), so the
  // tablet's live pose guide agrees with the server about left and right.
  const yawFlip = (process.env.FACE_YAW_FLIP ?? 'false').toLowerCase() === 'true';
  return { challenge_id: id, poses, expires_in: CHALLENGE_SECONDS, yaw_flip: yawFlip };
};

// Removes the challenge (single use) and returns its poses.
export const takeChallenge = (id) => {
  prune();
  const entry = typeof id === 'string' ? challenges.get(id) : undefined;
  if (!entry) throw new AppError('This face check expired. Please start again.', 400, 'challenge_expired');
  challenges.delete(id);
  return entry.poses;
};

// One image per pose, as data URLs or plain base64; returns plain base64 strings.
export const readFrames = (frames, poses) => {
  if (!Array.isArray(frames) || frames.length !== poses.length)
    throw new AppError(`Send ${poses.length} camera frame(s), one per pose`, 400);
  return frames.map((frame) => {
    const match = typeof frame === 'string'
      && /^(?:data:image\/(?:jpeg|jpg|png|webp);base64,)?([A-Za-z0-9+/=\s]+)$/.exec(frame);
    const b64 = match ? match[1].replace(/\s+/g, '') : '';
    if (b64.length < 64) throw new AppError('Each frame must be a JPEG, PNG or WebP image', 400);
    if (b64.length > MAX_FRAME_B64) throw new AppError('A camera frame is too large', 413);
    return b64;
  });
};
