import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, seed, startFakeModel, startApp } from './helpers/testEnv.js';
import { upsertClassSlot } from '../services/classSync.js';

let model;
let app;
let adminCookie;

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
});

after(async () => {
  await app?.close();
  await model?.close();
});

const NEW = 'SWH00200';
let wed; // Embedded, Wednesday 14:00–15:30
let fri; // Embedded, Friday 14:00–16:00

const as = (cookie) => ({
  get: (url) => app.request('GET', url, null, cookie),
  post: (url, body) => app.request('POST', url, body, cookie),
  del: (url) => app.request('DELETE', url, null, cookie),
});
const loginWith = async (id, password) => {
  const res = await app.request('POST', '/api/auth/login', { id, password });
  return res.headers.get('set-cookie').split(';')[0];
};
const makeClass = async (day, start, end) => {
  const res = await as(adminCookie).post('/api/admin/classes',
    { course_id: 1, day_of_week: day, start_time: start, end_time: end, teacher_id: 'teacher1' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id;
};

beforeEach(async () => {
  await seed(app.pool);
  adminCookie = await app.login('admin');
  await as(adminCookie).post('/api/admin/accounts', { id: NEW, password: 'pass1', role: 'student' });
  wed = await makeClass(3, '14:00', '15:30');
  fri = await makeClass(5, '14:00', '16:00');
});

describe('admin enrols a student in an existing class session', () => {
  test('the picker lists every session with day, time and teacher, so two sessions of one course differ', async () => {
    const res = await as(adminCookie).get(`/api/admin/accounts/${NEW}/classes`);
    assert.equal(res.status, 200);
    const embedded = res.body.data.filter((c) => c.course_name === 'Embedded');
    const byId = Object.fromEntries(embedded.map((c) => [c.id, c]));
    assert.deepEqual(
      [byId[wed].day_of_week, byId[wed].start_time, byId[wed].end_time, byId[wed].teacher_id], [3, '14:00:00', '15:30:00', 'teacher1']);
    assert.deepEqual([byId[fri].day_of_week, byId[fri].start_time], [5, '14:00:00']);
    assert.ok(embedded.every((c) => c.enrolled === false));
  });

  test('enrolling names the exact session, and the student sees the class and a notification', async () => {
    const res = await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: ` ${NEW} ` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.match(res.body.message, /Embedded \(Friday 14:00–16:00, teacher1, #\d+\)/);

    const students = await as(adminCookie).get(`/api/admin/classes/${fri}/students`);
    assert.deepEqual(students.body.data.map((s) => [s.user_id, s.added_by_admin]), [[NEW, true]]);

    const picker = await as(adminCookie).get(`/api/admin/accounts/${NEW}/classes`);
    assert.equal(picker.body.data.find((c) => c.id === fri).enrolled, true);
    assert.equal(picker.body.data.find((c) => c.id === wed).enrolled, false);

    const student = as(await loginWith(NEW, 'pass1'));
    const timetable = await student.get('/api/timetable/me');
    assert.deepEqual(timetable.body.data.map((c) => c.id), [fri]);
    const notes = await student.get('/api/notifications');
    const note = notes.body.data.find((n) => n.type === 'class_enrolled');
    assert.equal(note.title, 'Added to Embedded');
    assert.match(note.body, /Friday 14:00–16:00 with teacher1/);

    const accounts = await as(adminCookie).get('/api/admin/accounts');
    assert.equal(accounts.body.data.find((a) => a.id === NEW).class_count, 1);
  });

  test('the same session twice, or an overlapping session, is refused with the clashing class named', async () => {
    await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: NEW });
    const again = await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: NEW });
    assert.equal(again.status, 409);
    assert.match(again.body.message, /already in Embedded \(Friday 14:00–16:00/);

    const overlap = await makeClass(5, '15:00', '17:00');
    const clash = await as(adminCookie).post(`/api/admin/classes/${overlap}/students`, { user_id: NEW });
    assert.equal(clash.status, 409);
    assert.match(clash.body.message, /already has Embedded \(Friday 14:00–16:00, teacher1, #\d+\) at that time/);

    // A different day of the same course is fine.
    assert.equal((await as(adminCookie).post(`/api/admin/classes/${wed}/students`, { user_id: NEW })).status, 201);
  });

  test('only students, known ids and real classes; admin only', async () => {
    assert.equal((await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: 'teacher1' })).status, 400);
    assert.equal((await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: 'nobody' })).status, 404);
    assert.equal((await as(adminCookie).post(`/api/admin/classes/${fri}/students`, {})).status, 400);
    assert.equal((await as(adminCookie).post('/api/admin/classes/9999/students', { user_id: NEW })).status, 404);
    // A directory student who never logged in can be enrolled too.
    assert.equal((await as(adminCookie).post(`/api/admin/classes/${wed}/students`, { user_id: 'user5' })).status, 201);
    const s1 = await app.login('s1');
    assert.equal((await as(s1).post(`/api/admin/classes/${fri}/students`, { user_id: NEW })).status, 403);
  });

  test('the admin can remove what they added, but not the directory enrolment', async () => {
    await as(adminCookie).post(`/api/admin/classes/${fri}/students`, { user_id: NEW });
    const removed = await as(adminCookie).del(`/api/admin/classes/${fri}/students/${NEW}`);
    assert.equal(removed.status, 200);
    assert.deepEqual((await as(adminCookie).get(`/api/admin/classes/${fri}/students`)).body.data, []);

    const directory = await as(adminCookie).del('/api/admin/classes/1/students/s1');
    assert.equal(directory.status, 409);
    assert.equal((await as(adminCookie).del(`/api/admin/classes/${fri}/students/${NEW}`)).status, 404);
  });

  test('the startup sync of directory classes keeps students the admin added', async () => {
    const slot = { key: 'dir-1', course: 'Embedded', day_of_week: 2, start_time: '08:00', end_time: '09:00', teacher_id: 't1' };
    const { timetableId } = await upsertClassSlot(app.pool, { ...slot, student_ids: ['s1'] });
    await as(adminCookie).post(`/api/admin/classes/${timetableId}/students`, { user_id: NEW });
    await upsertClassSlot(app.pool, { ...slot, student_ids: ['s2'] });
    const { rows } = await app.pool.query(
      'SELECT user_id, added_by_admin FROM timetable_user WHERE timetable_id = $1 ORDER BY user_id COLLATE "C"', [timetableId]);
    assert.deepEqual(rows, [{ user_id: NEW, added_by_admin: true }, { user_id: 's2', added_by_admin: false }]);
  });
});

describe('accounts page: classes at creation, password reset', () => {
  test('a new student put in two sessions at the same time is refused, naming both', async () => {
    const overlap = await makeClass(5, '15:00', '17:00');
    const res = await as(adminCookie).post('/api/admin/accounts',
      { id: 'SWH00300', role: 'student', password: 'pass1', class_ids: [fri, overlap] });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Embedded \(Friday 14:00–16:00, teacher1, #\d+\) and Embedded \(Friday 15:00–17:00, teacher1, #\d+\) are at the same time/);
    assert.equal((await app.request('POST', '/api/auth/login', { id: 'SWH00300', password: 'pass1' })).status, 401);
  });

  test('classes picked at creation are admin enrolment: listed as such and removable', async () => {
    const res = await as(adminCookie).post('/api/admin/accounts',
      { id: 'SWH00301', role: 'student', password: 'pass1', class_ids: [wed, fri] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const students = await as(adminCookie).get(`/api/admin/classes/${wed}/students`);
    assert.deepEqual(students.body.data.map((s) => [s.user_id, s.added_by_admin]), [['SWH00301', true]]);
    assert.equal((await as(adminCookie).del(`/api/admin/classes/${wed}/students/SWH00301`)).status, 200);
  });

  test('the admin resets a password; a directory person with no account yet is refused', async () => {
    const reset = (id, password) => app.request('PATCH', `/api/admin/accounts/${id}/password`, { password }, adminCookie);
    assert.equal((await reset(NEW, 'newpass')).status, 200);
    assert.equal((await app.request('POST', '/api/auth/login', { id: NEW, password: 'pass1' })).status, 401);
    assert.equal((await app.request('POST', '/api/auth/login', { id: NEW, password: 'newpass' })).status, 200);
    assert.equal((await reset(NEW, '12')).status, 400);
    assert.equal((await reset('user5', 'newpass')).status, 404);
    assert.equal((await reset('admin', 'newpass')).status, 404, 'not the admin account');
  });
});
