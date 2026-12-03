import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, seed, startFakeModel, startApp } from './helpers/testEnv.js';

let model;
let app;
let adminCookie;
let studentCookie;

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
  adminCookie ??= await app.login('admin');
  studentCookie ??= await app.login('s1');
});

const login = (id, password) => app.request('POST', '/api/auth/login', { id, password });
const create = (body, cookie = adminCookie) => app.request('POST', '/api/admin/students', body, cookie);

describe('admin creates student accounts', () => {
  test('a new student logs in straight away with the id and password the admin set', async () => {
    const res = await create({ id: '  SWH00123 ', password: 'secret1' });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.data, { id: 'SWH00123', role: 'student' });

    const [row] = (await app.pool.query(
      `SELECT u.password_hash, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = 'SWH00123'`)).rows;
    assert.equal(row.role, 'student');
    assert.notEqual(row.password_hash, 'secret1', 'stored hashed');

    assert.equal((await login('SWH00123', 'wrong')).status, 401);
    const ok = await login('SWH00123', 'secret1');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user?.role ?? ok.body.data?.role ?? ok.body.role, 'student');
  });

  test('the list shows the new account, marked as created by the admin', async () => {
    await create({ id: 'SWH00124', password: 'secret1' });
    const res = await app.request('GET', '/api/admin/students', null, adminCookie);
    assert.equal(res.status, 200);
    const row = res.body.data.find((s) => s.id === 'SWH00124');
    assert.equal(row.source, 'admin');
    assert.equal(row.has_password, true);
    assert.equal(row.has_class, false);
    assert.ok(res.body.data.some((s) => s.id === 's1' && s.has_class));
    assert.ok(!res.body.data.some((s) => s.id === 'admin' || s.id === 't1'), 'students only');
  });

  test('duplicate ids, bad ids, short passwords and directory teachers are refused', async () => {
    await create({ id: 'SWH00128', password: 'secret1' });
    assert.equal((await create({ id: 'SWH00128', password: 'other1' })).status, 409);
    assert.equal((await create({ id: 'admin', password: 'secret1' })).status, 409);
    assert.equal((await create({ id: 'teacher1', password: 'secret1' })).status, 409);
    assert.equal((await create({ id: 'a b', password: 'secret1' })).status, 400);
    assert.equal((await create({ id: 'ok-id', password: '123' })).status, 400);
    assert.equal((await create({ password: 'secret1' })).status, 400);
  });

  test('only the admin can create accounts', async () => {
    assert.equal((await create({ id: 'SWH00125', password: 'secret1' }, studentCookie)).status, 403);
    assert.equal((await create({ id: 'SWH00125', password: 'secret1' }, null)).status, 401);
  });

  test('the admin can reset a student password', async () => {
    await create({ id: 'SWH00126', password: 'secret1' });
    const res = await app.request('PATCH', '/api/admin/students/SWH00126/password', { password: 'newpass' }, adminCookie);
    assert.equal(res.status, 200);
    assert.equal((await login('SWH00126', 'secret1')).status, 401);
    assert.equal((await login('SWH00126', 'newpass')).status, 200);
    assert.equal((await app.request('PATCH', '/api/admin/students/admin/password', { password: 'newpass' }, adminCookie)).status, 404);
  });

  test('a created student can register a face at the kiosk', async () => {
    await create({ id: 'SWH00127', password: 'secret1' });
    const res = await app.request('POST', '/api/auth/face/check-student',
      { id: 'SWH00127', mode: 'face-registration' }, null, { 'X-Kiosk-Key': 'test-kiosk-key' });
    assert.equal(res.status, 200);
  });
});

describe('admin creates teacher accounts', () => {
  const createTeacher = (body) => app.request('POST', '/api/admin/accounts', { ...body, role: 'teacher' }, adminCookie);

  test('a new teacher logs in as a teacher straight away', async () => {
    const res = await createTeacher({ id: 'GV0042', password: 'teach42' });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.data, { id: 'GV0042', role: 'teacher' });
    const ok = await login('GV0042', 'teach42');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.role, 'teacher');

    const list = await app.request('GET', '/api/admin/accounts?role=teacher', null, adminCookie);
    const row = list.body.data.find((t) => t.id === 'GV0042');
    assert.equal(row.source, 'admin');
    assert.equal(row.teaching_classes, 0);
    assert.ok(list.body.data.some((t) => t.id === 't1'));
    assert.ok(!list.body.data.some((t) => t.id === 's1'), 'teachers only');
  });

  test('the new teacher keeps every teacher function: class teacher, request approver, supervisor', async () => {
    await createTeacher({ id: 'GV0043', password: 'teach43' });

    const teachers = await app.request('GET', '/api/admin/teachers', null, adminCookie);
    assert.ok(teachers.body.data.some((t) => t.id === 'GV0043'), 'offered in the class form');

    const cls = await app.request('POST', '/api/admin/classes',
      { course_id: 1, day_of_week: 2, start_time: '08:00', end_time: '09:30', teacher_id: 'GV0043' }, adminCookie);
    assert.equal(cls.status, 201, JSON.stringify(cls.body));
    const list = await app.request('GET', '/api/admin/accounts?role=teacher', null, adminCookie);
    assert.equal(list.body.data.find((t) => t.id === 'GV0043').teaching_classes, 1);

    const options = await app.request('GET', '/api/requests/options', null, studentCookie);
    assert.ok(options.body.data.teachers.some((t) => t.id === 'GV0043'), 'offered as supervising teacher');

    const starts = new Date(Date.now() + 3 * 86400000);
    starts.setUTCHours(2, 0, 0, 0);
    const ends = new Date(starts.getTime() + 3600000);
    const free = await app.request('GET',
      `/api/requests/free-teachers?starts_at=${starts.toISOString()}&ends_at=${ends.toISOString()}`, null, studentCookie);
    assert.equal(free.status, 200, JSON.stringify(free.body));
    const me = free.body.data.find((t) => t.id === 'GV0043');
    assert.ok(me, 'can be picked as approver');
    assert.equal(me.has_account, true);

  });

  test('role must be student or teacher; a directory student cannot become a teacher', async () => {
    assert.equal((await app.request('POST', '/api/admin/accounts', { id: 'X0001', password: 'pass1', role: 'admin' }, adminCookie)).status, 400);
    assert.equal((await createTeacher({ id: 'user3', password: 'pass1' })).status, 409);
  });

  test('the admin can reset a teacher password, but not through the student role', async () => {
    await createTeacher({ id: 'GV0044', password: 'teach44' });
    assert.equal((await app.request('PATCH', '/api/admin/accounts/GV0044/password', { password: 'x1234', role: 'student' }, adminCookie)).status, 404);
    assert.equal((await app.request('PATCH', '/api/admin/accounts/GV0044/password', { password: 'x1234', role: 'teacher' }, adminCookie)).status, 200);
    assert.equal((await login('GV0044', 'x1234')).status, 200);
  });
});
