import express from 'express';
import {
  login,
  logout,
  getMe,
  handleFaceCapture,
  handleCheckStudentId,
  handleFaceVerification,
} from '../controllers/AuthController.js';
import { validateLogin } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimiter.js';
import { requireKioskKey } from '../middleware/kioskKey.js';

const router = express.Router();

router.post('/login',               loginLimiter, validateLogin, login);
router.post('/logout',              logout);
router.get('/me',                   getMe);
// Face registration runs on the kiosk tablet: X-Kiosk-Key, no user session.
router.post('/face/capture',        requireKioskKey, handleFaceCapture);
router.post('/face/check-student',  requireKioskKey, handleCheckStudentId);
router.post('/face/verify',         requireKioskKey, handleFaceVerification);

export default router;
