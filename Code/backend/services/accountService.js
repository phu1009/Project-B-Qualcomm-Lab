import bcrypt from 'bcrypt';
import { getUserByUserId, createUser, getAccountsByRole, setPasswordHash } from '../models/User.js';
import { getMockUser } from './mockDirectory.js';
import { AppError } from '../utils/AppError.js';

// Accounts the lab admin creates for a new student or teacher, so they can log
// in straight away with the id and password the admin gives them. A created
// teacher has the same rights as a directory teacher (see services/teachers.js).
const SALT_ROUNDS = 10;
const ROLES = { student: 'Student', teacher: 'Teacher' };
const ID_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const MIN_PASSWORD = 4;
const MAX_PASSWORD = 72; // bcrypt ignores anything longer

const checkRole = (role) => {
  if (!Object.hasOwn(ROLES, role)) throw new AppError('role must be student or teacher', 400);
  return role;
};

const cleanId = (id, role) => {
  const value = typeof id === 'string' ? id.trim() : '';
  if (!ID_PATTERN.test(value))
    throw new AppError(`${ROLES[role]} ID must be 3-32 characters: letters, digits, dot, dash or underscore`, 400);
  return value;
};

const checkPassword = (password) => {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD)
    throw new AppError(`Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`, 400);
};

export const listAccounts = async (role) => {
  const rows = await getAccountsByRole(checkRole(role));
  return Promise.all(rows.map(async (row) => ({
    ...row,
    has_class: row.enrolled_classes > 0,
    source: (await getMockUser(row.id)) ? 'directory' : 'admin',
  })));
};

export const createAccount = async ({ id, password, role }) => {
  checkRole(role);
  const accountId = cleanId(id, role);
  checkPassword(password);
  if (await getUserByUserId(accountId)) throw new AppError(`An account with ID ${accountId} already exists`, 409);
  const known = await getMockUser(accountId);
  if (known && known.role !== role)
    throw new AppError(`${accountId} is a ${known.role} in the school directory, not a ${role}`, 409);

  const hash = await bcrypt.hash(password, SALT_ROUNDS);
  try {
    const user = await createUser(accountId, hash, role);
    return { id: user.id, role: user.role };
  } catch (err) {
    if (err.code === '23505') throw new AppError(`An account with ID ${accountId} already exists`, 409);
    throw err;
  }
};

export const resetPassword = async (id, password, role) => {
  checkRole(role);
  checkPassword(password);
  const user = await getUserByUserId(String(id));
  if (!user || user.role !== role) throw new AppError(`${ROLES[role]} account not found`, 404);
  await setPasswordHash(user.id, await bcrypt.hash(password, SALT_ROUNDS));
  return { id: user.id };
};

// Kept for the Students endpoints.
export const listStudentAccounts = () => listAccounts('student');
export const createStudentAccount = ({ id, password }) => createAccount({ id, password, role: 'student' });
export const resetStudentPassword = (id, password) => resetPassword(id, password, 'student');
