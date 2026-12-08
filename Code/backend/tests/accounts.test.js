import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestDatabase, seed, startFakeModel, startApp, KIOSK_KEY, TOKENS, link, returnPhoto } from './helpers/testEnv.js';
import { returnPhotoDir } from '../services/returnPhotos.js';
import { upsertClassSlot } from '../services/classSync.js';
import { resetDemoData } from '../scripts/resetDemo.js';

let model;
let app;
let adminCookie;
const q = async (sql, params) => (await app.pool.query(sql, params)).rows;
const create = (body, cookie = adminCookie) => app.request('POST', '/api/admin/accounts', body, cookie);
const list = async () => (await app.request('GET', '/api/admin/accounts', null, adminCookie)).body.data;
const loginAs = (id, password) => app.request('POST', '/api/auth/login', { id, password });

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  adminCookie = await app.login('admin');
});

test('only the admin can list and create accounts', async () => {
  const student = await app.login('s1');
  assert.equal((await create({ id: 'new1', role: 'student' }, student)).status, 403);
  assert.equal((await create({ id: 'new1', role: 'student' }, null)).status, 401);
  assert.equal((await app.request('GET', '/api/admin/accounts', null, student)).status, 403);
});

test('a new student with a password and a class can log in and is enrolled', async () => {
  const res = await create({ id: ' newstudent ', role: 'student', password: 'secret1', class_ids: [1] });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(
    [res.body.data.id, res.body.data.role, res.body.data.source, res.body.data.class_count, res.body.data.has_password],
    ['newstudent', 'student', 'admin', 1, true]);
  assert.equal(res.body.data.created_by, 'admin');
  assert.equal((await loginAs('newstudent', 'wrong')).status, 401);
  const ok = await loginAs('newstudent', 'secret1');
  assert.deepEqual([ok.status, ok.body.user?.role ?? ok.body.data?.role ?? ok.body.role], [200, 'student']);
  assert.equal((await q("SELECT 1 FROM timetable_user WHERE timetable_id = 1 AND user_id = 'newstudent'")).length, 1);
  const listed = (await list()).find((a) => a.id === 'newstudent');
  assert.equal(listed.source, 'admin');
});

test('without a password the first login sets it', async () => {
  assert.equal((await create({ id: 'nopass', role: 'student' })).status, 201);
  assert.equal((await loginAs('nopass', 'chosen')).status, 200);
  assert.equal((await loginAs('nopass', 'other')).status, 401);
  assert.equal((await loginAs('nopass', 'chosen')).status, 200);
});

test('bad input and taken ids are refused', async () => {
  const cases = [
    [{ id: 'a', role: 'student' }, 400],
    [{ id: 'x'.repeat(33), role: 'student' }, 400],
    [{ id: 'has space', role: 'student' }, 400],
    [{ id: 'okid', role: 'admin' }, 400],
    [{ id: 'okid', role: 'student', password: 'abc' }, 400],
    [{ id: 'okid', role: 'teacher', class_ids: [1] }, 400],
    [{ id: 'okid', role: 'student', class_ids: [999] }, 400],
    [{ id: 's1', role: 'student' }, 409],
    [{ id: 'user1', role: 'student' }, 409],
  ];
  for (const [body, status] of cases)
    assert.equal((await create(body)).status, status, JSON.stringify(body));
  assert.equal((await q("SELECT 1 FROM users WHERE id = 'okid'")).length, 0, 'nothing half-created');
});

test('a new teacher can be picked as a class teacher', async () => {
  assert.equal((await create({ id: 'newteacher', role: 'teacher', password: 'secret1' })).status, 201);
  const teachers = (await app.request('GET', '/api/admin/teachers', null, adminCookie)).body.data;
  assert.ok(teachers.some((t) => t.id === 'newteacher'));
  assert.ok(teachers.some((t) => t.id === 'teacher1'), 'directory teachers are still there');
  const [cls] = await q('SELECT course_id, day_of_week, start_time, end_time FROM timetable WHERE id = 1');
  const res = await app.request('PATCH', '/api/admin/classes/1', { ...cls, teacher_id: 'newteacher' }, adminCookie);
  assert.equal((await q('SELECT teacher_id FROM timetable WHERE id = 1'))[0].teacher_id, 'newteacher');
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test('a new teacher can supervise extracurricular requests and approve coursework ones', async () => {
  assert.equal((await create({ id: 'newteacher', role: 'teacher', password: 'secret1' })).status, 201);
  const student = await app.login('s1');
  const options = (await app.request('GET', '/api/requests/options', null, student)).body.data;
  assert.ok(options.teachers.some((t) => t.id === 'newteacher'), 'extracurricular supervisor list');
  const at = (m) => new Date(Date.now() + m * 60_000).toISOString();
  const window = { starts_at: at(10), ends_at: at(130) };

  const extra = await app.request('POST', '/api/requests',
    { ...window, kind: 'borrow', borrow_type: 'extracurricular', item_id: 4, chosen_teacher_id: 'newteacher' }, student);
  assert.equal(extra.status, 201, JSON.stringify(extra.body));
  const [told] = await q("SELECT data FROM notifications WHERE user_id = 'newteacher' AND type = 'new_request'");
  assert.equal(told.data.fyi, true, 'the supervisor is told');

  // Made the teacher of s1's class, they approve s1's coursework request.
  await q("UPDATE timetable SET teacher_id = 'newteacher' WHERE id = 1");
  const course = await app.request('POST', '/api/requests',
    { ...window, kind: 'borrow', borrow_type: 'coursework', item_id: 4, timetable_id: 1 }, student);
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const teacher = (await loginAs('newteacher', 'secret1')).headers.get('set-cookie').split(';')[0];
  const queue = (await app.request('GET', '/api/requests/to-approve', null, teacher)).body;
  assert.deepEqual(queue.data.map((r) => r.id), [course.body.data.id]);
  assert.equal((await app.request('PATCH', `/api/requests/${course.body.data.id}/decision`,
    { decision: 'approve' }, teacher)).status, 200);
});

test('the list shows directory people and admin-made accounts', async () => {
  await create({ id: 'zz-student', role: 'student' });
  const accounts = await list();
  const user1 = accounts.find((a) => a.id === 'user1');
  assert.deepEqual([user1.source, user1.role], ['directory', 'student']);
  assert.ok(accounts.find((a) => a.id === 'teacher1'));
  assert.equal(accounts.find((a) => a.id === 'zz-student').has_password, false);
  assert.ok(!accounts.some((a) => a.id === 'admin'), 'admins are not listed');
});

test('a new student can register a face at the kiosk', async () => {
  await create({ id: 'facestudent', role: 'student' });
  const res = await app.request('POST', '/api/auth/face/check-student',
    { id: 'facestudent', mode: 'face-registration' }, null, { 'X-Kiosk-Key': KIOSK_KEY });
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test('the directory class sync keeps admin-made students in the class list', async () => {
  await create({ id: 'keepme', role: 'student' });
  const slot = { key: 'test-sync', course: 'Embedded', day_of_week: 1, start_time: '09:00', end_time: '10:00', teacher_id: 't1' };
  const { timetableId } = await upsertClassSlot(app.pool, { ...slot, student_ids: ['s1'] });
  await q("INSERT INTO timetable_user (timetable_id, user_id) VALUES ($1, 'keepme'), ($1, 's2')", [timetableId]);
  await upsertClassSlot(app.pool, { ...slot, student_ids: ['s1'] });
  const ids = (await q('SELECT user_id FROM timetable_user WHERE timetable_id = $1 ORDER BY user_id', [timetableId]))
    .map((r) => r.user_id);
  assert.deepEqual(ids, ['keepme', 's1'], 's2 (not in the list) is removed, keepme stays');
});

test('reset:demo keeps admin-made accounts', async () => {
  await create({ id: 'survivor', role: 'student', password: 'secret1', class_ids: [1] });
  const result = await resetDemoData(app.pool);
  assert.ok(!result.deletedUsers.includes('survivor'));
  assert.ok(result.deletedUsers.includes('s1'));
  assert.equal((await loginAs('survivor', 'secret1')).status, 200);
});

const remove = (id, cookie = adminCookie) => app.request('DELETE', `/api/admin/accounts/${id}`, null, cookie);

test('only the admin deletes, and only student or teacher accounts', async () => {
  const student = await app.login('s2');
  assert.equal((await remove('s1', student)).status, 403);
  assert.equal((await remove('nobody')).status, 404);
  assert.equal((await remove('admin')).status, 403);
  assert.equal((await q("SELECT 1 FROM users WHERE id IN ('s1', 'admin')")).length, 2);
});

test('a student with an item out is refused; once returned, they and their history go', async () => {
  const s1 = await app.login('s1');
  const [loan] = await q(`INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at)
                          VALUES (1, 's1', 1, NOW() + INTERVAL '1 hour') RETURNING id`);
  assert.equal((await returnPhoto(app, s1, loan.id, link(TOKENS.uno))).status, 200);
  const [photo] = await q('SELECT file_name FROM return_photos WHERE reservation_id = $1', [loan.id]);
  const photoFile = path.join(returnPhotoDir(), photo.file_name);
  assert.ok(fs.existsSync(photoFile));

  const refused = await remove('s1');
  assert.deepEqual([refused.status, refused.body.code], [409, 'has_loans'], JSON.stringify(refused.body));
  assert.equal((await q("SELECT 1 FROM users WHERE id = 's1'")).length, 1, 'nothing deleted');

  await q('UPDATE reservations SET actual_return_date = NOW() WHERE id = $1', [loan.id]);
  const res = await remove('s1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.loans_deleted, 1);
  assert.equal((await q("SELECT 1 FROM users WHERE id = 's1'")).length, 0);
  assert.equal((await q("SELECT 1 FROM reservations WHERE user_id = 's1'")).length, 0);
  assert.equal((await q("SELECT 1 FROM timetable_user WHERE user_id = 's1'")).length, 0);
  assert.ok(!fs.existsSync(photoFile), 'the return photo file is removed');
  assert.equal((await app.request('GET', '/api/notifications', null, s1)).status, 401, 'logged out');
  assert.equal((await q("SELECT 1 FROM users WHERE id = 's2'")).length, 1, 'others untouched');
});

test('an admin-made account can be deleted and cannot log in again', async () => {
  await create({ id: 'gone', role: 'student', password: 'secret1', class_ids: [1] });
  assert.equal((await remove('gone')).status, 200);
  assert.equal((await loginAs('gone', 'secret1')).status, 401);
  assert.ok(!(await list()).some((a) => a.id === 'gone'));
});

test('deleting a teacher leaves their classes without a teacher and cancels requests waiting on them', async () => {
  await q("UPDATE timetable SET teacher_id = 't1' WHERE id = 1");
  const student = await app.login('s1');
  const at = (m) => new Date(Date.now() + m * 60_000).toISOString();
  const made = await app.request('POST', '/api/requests', {
    starts_at: at(10), ends_at: at(130), kind: 'borrow', borrow_type: 'coursework', item_id: 4, timetable_id: 1,
  }, student);
  assert.equal(made.status, 201, JSON.stringify(made.body));

  const res = await remove('t1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.data.requests_cancelled, res.body.data.classes_without_teacher], [1, 1]);
  assert.equal((await q('SELECT teacher_id FROM timetable WHERE id = 1'))[0].teacher_id, null);
  assert.equal((await q('SELECT status FROM requests WHERE id = $1', [made.body.data.id]))[0].status, 'cancelled');
  const [told] = await q("SELECT title FROM notifications WHERE user_id = 's1' AND type = 'request_denied'");
  assert.equal(told.title, 'Request cancelled');
});
