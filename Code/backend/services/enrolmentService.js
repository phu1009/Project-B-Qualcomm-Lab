import { pool } from '../config/db.js';
import {
  getClassById, getClassesForStudent, findClash, getEnrolment, addEnrolment, removeEnrolment,
} from '../models/Timetable.js';
import { findPerson } from './people.js';
import { notify } from './notifications.js';
import { AppError } from '../utils/AppError.js';

// The lab admin enrols a student in an existing class slot. A course can run in
// several sessions (e.g. Embedded Systems on Wednesday and on Friday), so every
// message names the exact session: course, day, time, teacher and class id.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (time) => String(time).slice(0, 5);

export const sessionText = (cls) =>
  `${DAYS[cls.day_of_week]} ${hhmm(cls.start_time)}–${hhmm(cls.end_time)}`;

export const classLabel = (cls) =>
  `${cls.course_name} (${sessionText(cls)}${cls.teacher_id ? `, ${cls.teacher_id}` : ''}, #${cls.id})`;

// A directory student (logged in or not) or a student account the admin created.
const findStudent = async (rawId) => {
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (!id) throw new AppError('user_id is required', 400);
  const person = await findPerson(id);
  if (!person) throw new AppError(`No student with ID ${id}`, 404);
  if (person.role !== 'student') throw new AppError(`${id} is a ${person.role}, not a student`, 400);
  return person.id;
};

const findClass = async (timetableId) => {
  const id = Number(timetableId);
  const cls = Number.isInteger(id) ? await getClassById(id) : null;
  if (!cls) throw new AppError('Class not found', 404);
  return cls;
};

export const listClassesForStudent = async (rawId) => getClassesForStudent(await findStudent(rawId));

export const enrolStudent = async (timetableId, rawId) => {
  const studentId = await findStudent(rawId);
  const cls = await findClass(timetableId);
  if (await getEnrolment(cls.id, studentId))
    throw new AppError(`${studentId} is already in ${classLabel(cls)}`, 409);
  const clash = await findClash(studentId, cls.id);
  if (clash)
    throw new AppError(`${studentId} already has ${classLabel(clash)} at that time`, 409);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const added = await addEnrolment(client, cls.id, studentId);
    if (!added) throw new AppError(`${studentId} is already in ${classLabel(cls)}`, 409);
    await notify(client, [studentId], {
      type: 'class_enrolled',
      title: `Added to ${cls.course_name}`,
      body: `${sessionText(cls)}${cls.teacher_id ? ` with ${cls.teacher_id}` : ''} (class #${cls.id}).`,
      data: { timetable_id: cls.id },
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return { timetable_id: cls.id, user_id: studentId, label: classLabel(cls) };
};

export const unenrolStudent = async (timetableId, rawId) => {
  const studentId = typeof rawId === 'string' ? rawId.trim() : '';
  const cls = await findClass(timetableId);
  const row = await getEnrolment(cls.id, studentId);
  if (!row) throw new AppError(`${studentId} is not in ${classLabel(cls)}`, 404);
  if (!row.added_by_admin)
    throw new AppError(`${studentId} is in this class through the school directory and cannot be removed here`, 409);
  await removeEnrolment(cls.id, studentId);
  return { timetable_id: cls.id, user_id: studentId, label: classLabel(cls) };
};
