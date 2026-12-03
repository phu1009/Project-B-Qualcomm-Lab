import express from 'express';
import { requireRoles, paginate } from '../middleware/auth.js';
import { scanFrameLimiter } from '../middleware/rateLimiter.js';
import {
  handleBorrow,
  handleReturn,
  handleGetMyReservations,
  handleGetAllReservations,
  handleVerifyKitFrame,
  handleVerifySingleFrame,
  handleGetAvailableKits,
} from '../controllers/ReservationController.js';

const router = express.Router();
// Students and teachers borrow and return the same way.
const borrower = requireRoles('student', 'teacher');

// ── Student / teacher ───────────────────────────────────────────────────────────────────
router.post('/',                  borrower,                   handleBorrow);
router.post('/scan-frame/kit',    borrower, scanFrameLimiter, handleVerifyKitFrame);
router.post('/scan-frame/single', borrower, scanFrameLimiter, handleVerifySingleFrame);
router.get('/kits',               borrower,                   handleGetAvailableKits);
router.get('/me',                 borrower, paginate,         handleGetMyReservations);
router.patch('/:id/return',       borrower,                   handleReturn);

// ── Admin ─────────────────────────────────────────────────────────────────────
router.get('/',                   requireRoles('admin'),  paginate, handleGetAllReservations);

export default router;
