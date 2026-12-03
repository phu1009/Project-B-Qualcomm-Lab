import crypto from 'crypto';
import { AppError } from '../utils/AppError.js';

// The attendance / registration tablet proves it is the kiosk with KIOSK_KEY,
// entered once on the device and sent as the X-Kiosk-Key header. No user
// session is involved, so no admin login stays open on the tablet.
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

export const requireKioskKey = (req, _res, next) => {
  const expected = process.env.KIOSK_KEY;
  if (!expected) return next(new AppError('The kiosk is not set up on the server (KIOSK_KEY)', 503));
  const given = req.get('X-Kiosk-Key');
  if (!given || !crypto.timingSafeEqual(digest(given), digest(expected)))
    return next(new AppError('This device is not an authorised kiosk', 401, 'kiosk_key_invalid'));
  next();
};
