// HTTP client for the Python face service. Keeps its status code and the
// {reason, message} it sends on 422, so users see why a face was rejected.
import { AppError } from '../utils/AppError.js';

const baseUrl = () => (process.env.FACE_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const FACE_TIMEOUT_MS = Number(process.env.FACE_TIMEOUT_MS) || 30000;

export const postFace = async (path, body) => {
  let response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FACE_TIMEOUT_MS),
    });
  } catch (error) {
    throw new AppError(
      error?.name === 'TimeoutError' ? 'Face service timed out' : 'Face service is unavailable',
      503,
    );
  }
  let data = null;
  try { data = await response.json(); } catch { /* handled below */ }
  if (response.ok && data) return data;

  const detail = data?.detail;
  if (response.status === 422 && detail?.message) {
    const error = new AppError(detail.message, 422);
    error.reason = detail.reason;
    throw error;
  }
  if (response.status === 404) throw new AppError('No face is registered for this account', 404);
  if (response.status === 400 || response.status === 413)
    throw new AppError(typeof detail === 'string' ? detail : 'The face image could not be read', 400);
  throw new AppError('Face service failed', 502);
};

// Throws a 422 AppError with a user-facing message unless the image shows exactly
// one real face that is big enough.
export const requireGoodFace = async (imageB64) => {
  const result = await postFace('/face/check', { image_b64: imageB64 });
  if (!result.ok) {
    const error = new AppError(result.message || 'Face image was not accepted', 422);
    error.reason = result.reason;
    throw error;
  }
  return result;
};
