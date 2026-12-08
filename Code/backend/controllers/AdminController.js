import { getTodaySessions, getAllClasses, getClassStudents,
         createClass, updateClass, deleteClass, getClassById } from '../models/Timetable.js';
import { getAllItems, addItem, updateItem, deleteItem,
         getAllItemUnits, addItemUnit, updateItemUnit, deleteItemUnit,
         getInventoryStats, getLabChecklist }           from '../models/Item.js';
import { getAllReservations, getReservationById,
         getPendingReturns,
         getReservationLogs, getDashboardStats }        from '../models/Reservation.js';
import { getAllLabs }                                    from '../models/Lab.js';
import { getAllCourses, findOrCreateCourse, deleteCourseIfUnused } from '../models/Course.js';
import { getAllFeedback }                                from '../models/Feedback.js';
import { AppError }                                      from '../utils/AppError.js';
import { pool }                                          from '../config/db.js';
import { registerUnitQrToken, resolveReturn }            from '../services/ReservationService.js';
import { getUserFace, deleteUserFaces }                  from '../services/faceStorage.js';
import { listTeachers }                                  from '../services/people.js';
import { readReturnPhoto }                               from '../services/returnPhotos.js';
import { readCheckoutPhoto }                             from '../services/checkoutPhotos.js';
import { createAccount, deleteAccount, listAccounts, resetAccountPassword } from '../services/accountService.js';
import { listClassesForStudent, enrolStudent, unenrolStudent } from '../services/enrolmentService.js';
import { updateUnitAndNotify }                           from '../services/watchService.js';
import fs                                                from 'fs';

// ── Dashboard ─────────────────────────────────────────────────────────────────
export const handleDashboard = async (req, res, next) => {
  try {
    const [reservationStats, inventoryStats, todaySessions] = await Promise.all([
      getDashboardStats(),
      getInventoryStats(),
      getTodaySessions(),
    ]);
    return res.json({
      active_borrows:    parseInt(reservationStats.active_borrows),
      pending_returns:   parseInt(reservationStats.pending_returns),
      overdue_borrows:   parseInt(reservationStats.overdue_borrows),
      borrowed_devices:  parseInt(inventoryStats.borrowed_count),
      maintenance_devices: parseInt(inventoryStats.maintenance_count),
      available_devices: parseInt(inventoryStats.available_count),
      today_sessions:    todaySessions,
    });
  } catch (err) { next(err); }
};

// ── Class Management ──────────────────────────────────────────────────────────
export const handleGetClasses = async (req, res, next) => {
  try {
    const result = await getAllClasses(req.pagination);
    return res.json(result);
  } catch (err) { next(err); }
};

export const handleGetClassStudents = async (req, res, next) => {
  try {
    const students = await getClassStudents(parseInt(req.params.id));
    return res.json({ data: students });
  } catch (err) { next(err); }
};

// A class's teacher must be a directory or admin-made teacher (picked from GET /teachers).
const checkTeacher = async (teacherId) => {
  if (teacherId === undefined || teacherId === null) return;
  const teachers = await listTeachers();
  if (!teachers.some((t) => t.id === teacherId))
    throw new AppError('teacher_id must be one of the teachers from GET /api/admin/teachers', 400);
};

export const handleGetTeachers = async (req, res, next) => {
  try {
    return res.json({ data: await listTeachers() });
  } catch (err) { next(err); }
};

// The class's course: course_name (typed by the admin; a new name creates the
// course) or course_id (an existing course).
const resolveCourseId = async ({ course_name, course_id }) => {
  if (typeof course_name === 'string' && course_name.trim()) return findOrCreateCourse(course_name);
  const id = Number(course_id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const handleCreateClass = async (req, res, next) => {
  try {
    const { day_of_week, start_time, end_time, teacher_id } = req.body;
    if (day_of_week == null || !start_time || !end_time)
      throw new AppError('day_of_week, start_time, end_time are required', 400);
    if (!teacher_id) throw new AppError('teacher_id is required: pick a teacher for the class', 400);
    await checkTeacher(teacher_id);
    const courseId = await resolveCourseId(req.body);
    if (!courseId) throw new AppError('Type the course name for this class', 400);
    const result = await createClass(courseId, day_of_week, start_time, end_time, teacher_id);
    return res.status(201).json({ message: 'Class created', data: result });
  } catch (err) { next(err); }
};

export const handleUpdateClass = async (req, res, next) => {
  try {
    const { day_of_week, start_time, end_time, teacher_id } = req.body;
    await checkTeacher(teacher_id);
    const before = await getClassById(parseInt(req.params.id));
    if (!before) throw new AppError('Class not found', 404);
    const courseId = (await resolveCourseId(req.body)) ?? before.course_id;
    const result = await updateClass(parseInt(req.params.id), courseId, day_of_week, start_time, end_time, teacher_id);
    if (!result) throw new AppError('Class not found', 404);
    if (before.course_id !== result.course_id) await deleteCourseIfUnused(before.course_id);
    return res.json({ message: 'Class updated', data: result });
  } catch (err) { next(err); }
};

export const handleDeleteClass = async (req, res, next) => {
  try {
    const result = await deleteClass(parseInt(req.params.id));
    if (!result) throw new AppError('Class not found', 404);
    await deleteCourseIfUnused(result.course_id);
    return res.json({ message: 'Class deleted' });
  } catch (err) { next(err); }
};

// ── Inventory (Items + Item Units) ────────────────────────────────────────────
export const handleGetItems = async (req, res, next) => {
  try {
    const items = await getAllItems();
    return res.json({ data: items });
  } catch (err) { next(err); }
};

export const handleAddItem = async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name) throw new AppError('name is required', 400);
    const item = await addItem(name);
    return res.status(201).json({ message: 'Item created', data: item });
  } catch (err) { next(err); }
};

export const handleUpdateItem = async (req, res, next) => {
  try {
    const { name } = req.body;
    const item = await updateItem(parseInt(req.params.id), name);
    if (!item) throw new AppError('Item not found', 404);
    return res.json({ message: 'Item updated', data: item });
  } catch (err) { next(err); }
};

export const handleDeleteItem = async (req, res, next) => {
  try {
    const item = await deleteItem(parseInt(req.params.id));
    if (!item) throw new AppError('Item not found', 404);
    return res.json({ message: 'Item deleted' });
  } catch (err) { next(err); }
};

export const handleGetItemUnits = async (req, res, next) => {
  try {
    const status = req.query.status || null;
    const result = await getAllItemUnits({
      ...req.pagination, status, missingQr: req.query.missing_qr === 'true',
    });
    return res.json(result);
  } catch (err) { next(err); }
};

export const handleAddItemUnit = async (req, res, next) => {
  try {
    const { item_id, lab_id } = req.body;
    if (!item_id) throw new AppError('item_id is required', 400);
    const unit = await addItemUnit(item_id, lab_id);
    return res.status(201).json({ message: 'Item unit created', data: unit });
  } catch (err) { next(err); }
};

export const handleUpdateItemUnit = async (req, res, next) => {
  try {
    const { lab_id, status } = req.body;
    const unit = await updateUnitAndNotify(parseInt(req.params.id), { labId: lab_id, status });
    if (!unit) throw new AppError('Item unit not found', 404);
    return res.json({ message: 'Item unit updated', data: unit });
  } catch (err) { next(err); }
};

// Body: { qr: "https://q.me-qr.com/<token>" | "<token>" | null }
export const handleSetItemUnitQrToken = async (req, res, next) => {
  try {
    if (!req.body || !('qr' in req.body)) throw new AppError('qr is required (use null to clear)', 400);
    const unit = await registerUnitQrToken(req.params.id, { qr: req.body.qr });
    return res.json({ message: unit.qr_token ? 'QR code registered' : 'QR code cleared', data: unit });
  } catch (err) { next(err); }
};

// Registered face image, admin only. Never cached by the browser.
export const handleGetUserFace = async (req, res, next) => {
  try {
    const face = await getUserFace(req.params.id);
    if (!face) throw new AppError('No face is registered for this user', 404);
    let image;
    try { image = await fs.promises.readFile(face.path); }
    catch { throw new AppError('Registered face file is missing', 404); }
    const isPng = image.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    res.set({
      'Content-Type': isPng ? 'image/png' : 'image/jpeg',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(image);
  } catch (err) { next(err); }
};

// Clears a registered face so the person can register again at the kiosk.
// ── Accounts ──────────────────────────────────────────────────────────────────
export const handleGetAccounts = async (req, res, next) => {
  try {
    return res.json({ data: await listAccounts() });
  } catch (err) { next(err); }
};

// { id, role: 'student' | 'teacher', password?, class_ids? }
export const handleCreateAccount = async (req, res, next) => {
  try {
    return res.status(201).json({ data: await createAccount(req.session.user, req.body ?? {}) });
  } catch (err) { next(err); }
};

export const handleResetAccountPassword = async (req, res, next) => {
  try {
    const result = await resetAccountPassword(req.params.id, req.body?.password);
    return res.json({ message: `Password of ${result.id} updated`, data: result });
  } catch (err) { next(err); }
};

export const handleDeleteAccount = async (req, res, next) => {
  try {
    const result = await deleteAccount(req.params.id);
    return res.json({ message: `${result.id} deleted`, data: result });
  } catch (err) { next(err); }
};

// Enrolment by the admin: one student in one existing class session.
export const handleGetStudentClasses = async (req, res, next) => {
  try {
    return res.json({ data: await listClassesForStudent(req.params.id) });
  } catch (err) { next(err); }
};

export const handleEnrolStudent = async (req, res, next) => {
  try {
    const result = await enrolStudent(req.params.id, req.body?.user_id);
    return res.status(201).json({ message: `${result.user_id} added to ${result.label}`, data: result });
  } catch (err) { next(err); }
};

export const handleUnenrolStudent = async (req, res, next) => {
  try {
    const result = await unenrolStudent(req.params.id, req.params.userId);
    return res.json({ message: `${result.user_id} removed from ${result.label}`, data: result });
  } catch (err) { next(err); }
};

export const handleGetFaces = async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT f.user_id, r.name AS role, f.created_at
         FROM user_faces f
         JOIN users u ON u.id = f.user_id
         LEFT JOIN roles r ON r.id = u.role_id
        ORDER BY f.created_at DESC`,
    );
    return res.json({ data: rows });
  } catch (err) { next(err); }
};

export const handleDeleteUserFace = async (req, res, next) => {
  try {
    const removed = await deleteUserFaces(req.params.id);
    if (!removed) throw new AppError('No face is registered for this user', 404);
    return res.json({ message: 'Face cleared; the person can register again' });
  } catch (err) { next(err); }
};

export const handleDeleteItemUnit = async (req, res, next) => {
  try {
    const unit = await deleteItemUnit(parseInt(req.params.id));
    if (!unit) throw new AppError('Item unit not found', 404);
    return res.json({ message: 'Item unit deleted' });
  } catch (err) { next(err); }
};

// ── Borrow & Return Management ────────────────────────────────────────────────
export const handleGetAllReservations = async (req, res, next) => {
  try {
    const { status, user_id, class_id, date_from, date_to } = req.query;
    const result = await getAllReservations({
      ...req.pagination,
      status:   status    || null,
      userId:   user_id   || null,
      classId:  class_id  ? parseInt(class_id) : null,
      dateFrom: date_from || null,
      dateTo:   date_to   || null,
    });
    return res.json(result);
  } catch (err) { next(err); }
};

export const handleGetReservationDetail = async (req, res, next) => {
  try {
    const reservation = await getReservationById(parseInt(req.params.id));
    if (!reservation) throw new AppError('Reservation not found', 404);
    return res.json({ data: reservation });
  } catch (err) { next(err); }
};

// ── Verification Panel ────────────────────────────────────────────────────────
export const handleGetPendingReturns = async (req, res, next) => {
  try {
    const result = await getPendingReturns(req.pagination);
    return res.json(result);
  } catch (err) { next(err); }
};

// A photo taken while the borrower scanned the item to return it.
export const handleGetReturnPhoto = async (req, res, next) => {
  try {
    const image = await readReturnPhoto(req.params.id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.send(image);
  } catch (err) { next(err); }
};

export const handleGetCheckoutPhoto = async (req, res, next) => {
  try {
    const image = await readCheckoutPhoto(req.params.kind, req.params.id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.send(image);
  } catch (err) { next(err); }
};

export const handleVerifyReturn = async (req, res, next) => {
  try {
    const result = await resolveReturn(req.params.id, { approved: true });
    return res.json({ message: 'Return verified', data: result });
  } catch (err) { next(err); }
};

export const handleReportIssue = async (req, res, next) => {
  try {
    const result = await resolveReturn(req.params.id, { approved: false });
    return res.json({ message: 'Issue reported, item marked as Broken', data: result });
  } catch (err) { next(err); }
};

// ── Logs ──────────────────────────────────────────────────────────────────────
export const handleGetLogs = async (req, res, next) => {
  try {
    const { user_id, class_id, date_from, date_to } = req.query;
    const result = await getReservationLogs({
      ...req.pagination,
      userId: user_id || null,
      classId: class_id ? parseInt(class_id) : null,
      dateFrom: date_from || null,
      dateTo: date_to || null,
    });
    return res.json(result);
  } catch (err) { next(err); }
};

// ── Labs & Courses (lookups) ──────────────────────────────────────────────────
export const handleGetLabs = async (req, res, next) => {
  try {
    const labs = await getAllLabs();
    return res.json({ data: labs });
  } catch (err) { next(err); }
};

export const handleGetCourses = async (req, res, next) => {
  try {
    const courses = await getAllCourses();
    return res.json({ data: courses });
  } catch (err) { next(err); }
};

// ── Lab Checklist (periodic maintenance/audit) ────────────────────────────────
export const handleGetLabChecklist = async (req, res, next) => {
  try {
    const labId = parseInt(req.params.labId);
    if (!labId) throw new AppError('lab_id is required', 400);
    const items = await getLabChecklist(labId);
    return res.json({ data: items });
  } catch (err) { next(err); }
};

// ── Feedback (admin view) ─────────────────────────────────────────────────────
export const handleGetFeedback = async (req, res, next) => {
  try {
    const result = await getAllFeedback(req.pagination);
    return res.json(result);
  } catch (err) { next(err); }
};
