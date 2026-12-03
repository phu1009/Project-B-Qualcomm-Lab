import express from 'express';
import { requireRoles, paginate } from '../middleware/auth.js';
import {
  handleDashboard,
  handleGetClasses, handleGetClassStudents,
  handleCreateClass, handleUpdateClass, handleDeleteClass,
  handleGetItems, handleAddItem, handleUpdateItem, handleDeleteItem,
  handleGetItemUnits, handleAddItemUnit, handleUpdateItemUnit, handleDeleteItemUnit,
  handleSetItemUnitQrToken, handleGetUserFace, handleGetTeachers, handleDeleteUserFace,
  handleGetFaces,
  handleGetAllReservations, handleGetReservationDetail,
  handleGetPendingReturns, handleVerifyReturn, handleReportIssue,
  handleGetLogs,
  handleGetLabs, handleGetCourses,
  handleGetLabChecklist,
  handleGetFeedback,
  handleGetStudents, handleCreateStudent, handleResetStudentPassword,
  handleGetAccounts, handleCreateAccount, handleResetAccountPassword,
} from '../controllers/AdminController.js';

const router = express.Router();
const admin = requireRoles('admin');

// Dashboard
router.get('/dashboard', admin, handleDashboard);

// Accounts: the admin creates one for a new student or teacher, who logs in straight away
router.get('/accounts',                admin,           handleGetAccounts);
router.post('/accounts',               admin,           handleCreateAccount);
router.patch('/accounts/:id/password', admin,           handleResetAccountPassword);
router.get('/students',                admin,           handleGetStudents);
router.post('/students',               admin,           handleCreateStudent);
router.patch('/students/:id/password', admin,           handleResetStudentPassword);

// Class Management
router.get('/teachers',          admin,           handleGetTeachers);
router.get('/classes',           admin, paginate, handleGetClasses);
router.get('/classes/:id/students', admin,        handleGetClassStudents);
router.post('/classes',          admin,           handleCreateClass);
router.patch('/classes/:id',     admin,           handleUpdateClass);
router.delete('/classes/:id',    admin,           handleDeleteClass);

// Inventory — Items (types)
router.get('/items',             admin,           handleGetItems);
router.post('/items',            admin,           handleAddItem);
router.patch('/items/:id',       admin,           handleUpdateItem);
router.delete('/items/:id',      admin,           handleDeleteItem);

// Inventory — Item Units (individual devices)
router.get('/item-units',        admin, paginate, handleGetItemUnits);
router.post('/item-units',       admin,           handleAddItemUnit);
router.patch('/item-units/:id',  admin,           handleUpdateItemUnit);
router.delete('/item-units/:id', admin,           handleDeleteItemUnit);
router.put('/item-units/:id/qr-token', admin,     handleSetItemUnitQrToken);

// Faces
router.get('/faces',                admin,           handleGetFaces);
router.get('/users/:id/face',       admin,           handleGetUserFace);
router.delete('/users/:id/face',    admin,           handleDeleteUserFace);

// Borrow & Return Management
router.get('/reservations',           admin, paginate, handleGetAllReservations);
router.get('/reservations/:id',       admin,           handleGetReservationDetail);

// Verification Panel
router.get('/pending-returns',        admin, paginate, handleGetPendingReturns);
router.patch('/reservations/:id/verify',  admin,       handleVerifyReturn);
router.patch('/reservations/:id/report',  admin,       handleReportIssue);

// Logs
router.get('/logs',                   admin, paginate, handleGetLogs);

// Lookups
router.get('/labs',                   admin,           handleGetLabs);
router.get('/courses',                admin,           handleGetCourses);
router.get('/labs/:labId/checklist',  admin,           handleGetLabChecklist);

// Feedback
router.get('/feedback',               admin, paginate, handleGetFeedback);

export default router;
