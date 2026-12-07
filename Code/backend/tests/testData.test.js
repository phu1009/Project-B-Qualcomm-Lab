// Real names instead of test data: typed course names, accounts made before
// created_by existed, the made-up directory switch, and clean:test-data.
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs   from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestDatabase, seed, startFakeModel, startApp } from './helpers/testEnv.js';
import { upsertClassSlot } from '../services/classSync.js';

const MIGRATION_023 = path.resolve(path.dirname(fileURLToPath(import.meta.url)),
  '../../database/migrations/023_admin_made_accounts.sql');

let model;
let app;
let adminCookie;
const q = async (sql, params) => (await app.pool.query(sql, params)).rows;
const admin = {
  get: (url) => app.request('GET', url, null, adminCookie),
  post: (url, body) => app.request('POST', url, body, adminCookie),
  patch: (url, body) => app.request('PATCH', url, body, adminCookie),
  del: (url) => app.request('DELETE', url, null, adminCookie),
};
const courseNames = async () => (await q('SELECT name FROM courses')).map((r) => r.name).sort();
const ROLE = { student: 1, admin: 2, teacher: 3 };
const addUser = (id, role, createdBy = null) =>
  q('INSERT INTO users (id, password_hash, role_id, created_by) VALUES ($1, $2, $3, $4)',
    [id, 'x', ROLE[role], createdBy]);

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
  await q(fs.readFileSync(MIGRATION_023, 'utf8')); // wider course names, as on a migrated database
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  adminCookie = await app.login('admin');
});

describe('a class with a typed course name', () => {
  const NAME = 'COS40006 Computing Technology Project B';
  const slot = { day_of_week: 2, start_time: '13:00', end_time: '15:00', teacher_id: 'teacher1' };

  test('a new name creates the course, and every item may be used in it', async () => {
    const res = await admin.post('/api/admin/classes', { ...slot, course_name: `  ${NAME} ` });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [course] = await q('SELECT id, name FROM courses WHERE name = $1', [NAME]);
    assert.ok(course, 'course created with the trimmed name');
    assert.equal(res.body.data.course_id, course.id);
    const items = await q('SELECT item_id FROM course_item WHERE course_id = $1 ORDER BY item_id', [course.id]);
    assert.deepEqual(items.map((r) => r.item_id), [1, 2, 3, 4]);
  });

  test('the same name in other letter case or spacing reuses the course', async () => {
    await admin.post('/api/admin/classes', { ...slot, course_name: NAME });
    const res = await admin.post('/api/admin/classes',
      { ...slot, day_of_week: 4, course_name: 'cos40006   computing technology PROJECT b' });
    assert.equal(res.status, 201);
    assert.deepEqual(await courseNames(), [NAME, 'Embedded']);
  });

  test('an existing course id still works', async () => {
    const res = await admin.post('/api/admin/classes', { ...slot, course_id: 1 });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.course_id, 1);
  });

  test('no course is refused', async () => {
    const res = await admin.post('/api/admin/classes', { ...slot, course_name: '  ' });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /course name/i);
  });

  test('renaming or deleting the only class of a course removes that course', async () => {
    const created = await admin.post('/api/admin/classes', { ...slot, course_name: NAME });
    const id = created.body.data.id;
    const renamed = await admin.patch(`/api/admin/classes/${id}`, { ...slot, course_name: 'COS30049 Computing Technology Innovation Project' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.deepEqual(await courseNames(), ['COS30049 Computing Technology Innovation Project', 'Embedded']);
    assert.equal((await admin.del(`/api/admin/classes/${id}`)).status, 200);
    assert.deepEqual(await courseNames(), ['Embedded']);
  });

  test('a name longer than 120 characters is refused', async () => {
    const res = await admin.post('/api/admin/classes', { ...slot, course_name: 'x'.repeat(121) });
    assert.equal(res.status, 400);
  });
});

describe('accounts made before created_by existed (migration 023)', () => {
  test('they become admin-made, so they are offered as class teachers', async () => {
    await addUser('JimmyLe', 'teacher');
    await addUser('SWH01234', 'student');
    await addUser('teacher1', 'teacher');
    await q(fs.readFileSync(MIGRATION_023, 'utf8'));
    const rows = await q(`SELECT id, created_by FROM users WHERE id IN ('JimmyLe', 'SWH01234', 'teacher1', 's1') ORDER BY id COLLATE "C"`);
    assert.deepEqual(rows, [
      { id: 'JimmyLe', created_by: 'admin' },
      { id: 'SWH01234', created_by: 'admin' },
      { id: 's1', created_by: 'admin' },
      { id: 'teacher1', created_by: null },
    ]);
    const teachers = (await admin.get('/api/admin/teachers')).body.data.map((t) => t.id);
    assert.ok(teachers.includes('JimmyLe'), teachers.join(','));
  });
});

describe('the made-up directory is off unless MOCK_DIRECTORY=on', () => {
  test('off: only admin-made teachers are offered, and teacher1 cannot log in', async () => {
    await addUser('JimmyLe', 'teacher', 'admin');
    process.env.MOCK_DIRECTORY = 'off';
    try {
      const teachers = (await admin.get('/api/admin/teachers')).body.data.map((t) => t.id);
      assert.deepEqual(teachers, ['JimmyLe']);
      const login = await app.request('POST', '/api/auth/login', { id: 'teacher1', password: 'teacher1' });
      assert.equal(login.status, 401);
    } finally {
      process.env.MOCK_DIRECTORY = 'on';
    }
  });
});

describe('npm run clean:test-data', () => {
  test('removes the test accounts, classes and courses, and keeps the real ones', async () => {
    const { cleanTestData, planCleanup } = await import('../scripts/cleanTestData.js');
    for (const id of ['teacher1', 'user1', 'user5']) await addUser(id, id.startsWith('teacher') ? 'teacher' : 'student');
    await addUser('JimmyLe', 'teacher', 'admin');
    await addUser('stu9', 'student', 'admin');

    const client = await app.pool.connect();
    let mock;
    let real;
    try {
      mock = (await upsertClassSlot(client, { key: 'mock-x', course: 'IoT Lab', day_of_week: 1,
        start_time: '09:00', end_time: '10:00', teacher_id: 'teacher1', student_ids: ['user1'] })).timetableId;
      real = (await upsertClassSlot(client, { key: null, course: 'COS40006 Project B', day_of_week: 3,
        start_time: '09:00', end_time: '10:00', teacher_id: 'JimmyLe', student_ids: ['user1', 'stu9'] })).timetableId;
    } finally {
      client.release();
    }
    const [cos1] = await q("INSERT INTO courses (name) VALUES ('cos1') RETURNING id");
    const [old] = await q(`INSERT INTO timetable (course_id, day_of_week, start_time, end_time)
                           VALUES ($1, 1, '08:00', '09:00') RETURNING id`, [cos1.id]);
    // user1 has unit 1 on loan; stu9 borrowed and returned unit 2 in the made-up class.
    await q("UPDATE item_units SET status = 'Borrowed' WHERE id = 1");
    await q(`INSERT INTO reservations (item_unit_id, user_id, due_at) VALUES (1, 'user1', NOW() + INTERVAL '1 hour')`);
    const [kept] = await q(`INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at, actual_return_date)
                            VALUES (2, 'stu9', $1, NOW(), NOW()) RETURNING id`, [mock]);
    await q(`INSERT INTO attendance (user_id, timetable_id, session_date) VALUES ('user1', $1, CURRENT_DATE),
             ('stu9', $1, CURRENT_DATE)`, [real]);
    const face = '0b1c2d3e-0000-4000-8000-000000000001.jpg';
    fs.writeFileSync(path.join(process.env.FACE_STORAGE_DIR, face), 'jpg');
    await q('INSERT INTO user_faces (user_id, file_name) VALUES ($1, $2)', ['user1', face]);
    await q(`INSERT INTO requests (requester_id, requester_role, kind, lab_id, chosen_teacher_id, starts_at, ends_at)
             VALUES ('stu9', 'student', 'lab_usage', 1, 'teacher1', NOW(), NOW() + INTERVAL '1 hour')`);

    const dry = await app.pool.connect();
    let plan;
    try {
      await dry.query('BEGIN READ ONLY');
      plan = await planCleanup(dry);
      await dry.query('ROLLBACK');
    } finally {
      dry.release();
    }
    assert.deepEqual(plan.users, ['teacher1', 'user1', 'user5']);
    assert.deepEqual(plan.classes.map((c) => c.id).sort(), [old.id, mock].sort());
    assert.deepEqual(plan.courses.map((c) => c.name).sort(), ['IoT Lab', 'cos1']);
    assert.equal((await q("SELECT COUNT(*)::int n FROM users WHERE id = 'user1'"))[0].n, 1, 'the plan changed nothing');

    const result = await cleanTestData(app.pool);
    assert.equal(result.unitsFreed, 1);
    assert.deepEqual(result.files.faces, [face]);
    fs.unlinkSync(path.join(process.env.FACE_STORAGE_DIR, face)); // the script's main() deletes the files

    const users = (await q('SELECT id FROM users')).map((r) => r.id).sort();
    assert.deepEqual(users, ['JimmyLe', 'admin', 's1', 's2', 'stu9', 't1']);
    assert.deepEqual(await courseNames(), ['COS40006 Project B', 'Embedded']);
    const classes = (await q('SELECT id FROM timetable ORDER BY id')).map((r) => r.id);
    assert.deepEqual(classes, [1, real]);
    assert.deepEqual((await q('SELECT user_id FROM timetable_user WHERE timetable_id = $1', [real])).map((r) => r.user_id),
      ['stu9'], 'the made-up student is taken off the real class');
    assert.deepEqual((await q('SELECT user_id FROM attendance')).map((r) => r.user_id), ['stu9']);
    assert.equal((await q("SELECT status FROM item_units WHERE id = 1"))[0].status, 'Available');
    assert.deepEqual(await q('SELECT timetable_id FROM reservations WHERE id = $1', [kept.id]), [{ timetable_id: null }],
      "a real account's loan stays, without the removed class");
    assert.equal((await q('SELECT COUNT(*)::int n FROM requests'))[0].n, 0, 'the request naming teacher1 is gone');
  });
});
