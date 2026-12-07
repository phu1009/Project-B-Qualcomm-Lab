import express from 'express';
import { requireRoles, paginate } from '../middleware/auth.js';
import {
  createRequest, listMyRequests, listToApprove, getRequestDetail, decideRequest,
  cancelRequest, listFreeTeachers, requestOptions, attachmentForDownload,
} from '../services/requestService.js';
import { savePdf, readPdf, pdfMaxBytes, pdfMaxMb } from '../services/requestFiles.js';

const router = express.Router();
const requester = requireRoles('student', 'teacher');
const anyone = requireRoles('student', 'teacher', 'admin');
const me = (req) => req.session.user;
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { next(err); }
};

// Form data: labs, items, my classes (with their teacher); and the PDF size limit.
router.get('/options', requester, wrap(async (req, res) => {
  res.json({ data: { ...(await requestOptions(me(req))), pdf_max_mb: pdfMaxMb() } });
}));

// Every teacher for [starts_at, ends_at): free ones first, busy = has a class then.
// ?starts_at=ISO&ends_at=ISO
router.get('/free-teachers', anyone, wrap(async (req, res) => {
  res.json({ data: await listFreeTeachers(req.query) });
}));

// Raw PDF body (Content-Type: application/pdf), up to REQUEST_PDF_MAX_MB (5–10 MB).
// Optional ?name= for display. Returns { id } to send as attachment_id.
router.post('/attachments', requester,
  (req, res, next) => express.raw({ type: 'application/pdf', limit: pdfMaxBytes() })(req, res, next),
  wrap(async (req, res) => {
    const saved = await savePdf(me(req).id, req.body, req.query.name);
    res.status(201).json({ data: saved });
  }));

router.post('/', requester, wrap(async (req, res) => {
  res.status(201).json({ message: 'Request sent', data: await createRequest(me(req), req.body ?? {}) });
}));

router.get('/me', requester, paginate, wrap(async (req, res) => {
  res.json(await listMyRequests(me(req), req.pagination));
}));

// Waiting for my decision: a teacher's own steps, or (admin) any admin step.
router.get('/to-approve', requireRoles('teacher', 'admin'), paginate, wrap(async (req, res) => {
  res.json(await listToApprove(me(req), req.pagination));
}));

router.get('/:id', anyone, wrap(async (req, res) => {
  res.json({ data: await getRequestDetail(me(req), req.params.id) });
}));

// The literature-review PDF: requester, approvers and admins only; always a download.
router.get('/:id/attachment', anyone, wrap(async (req, res) => {
  const file = await attachmentForDownload(me(req), req.params.id);
  const body = await readPdf(file.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${file.name.replace(/"/g, '')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(body);
}));

// { decision: 'approve' | 'deny', reason }  (reason required to deny)
router.patch('/:id/decision', requireRoles('teacher', 'admin'), wrap(async (req, res) => {
  res.json({ data: await decideRequest(me(req), req.params.id, req.body ?? {}) });
}));

router.patch('/:id/cancel', requester, wrap(async (req, res) => {
  res.json({ data: await cancelRequest(me(req), req.params.id) });
}));

export default router;
