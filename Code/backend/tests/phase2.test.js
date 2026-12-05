import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestDatabase, seed, startFakeModel, startApp,
  TOKENS, UNITS, link, JPEG_B64, singleResult, det, returnScan,
} from './helpers/testEnv.js';

let model;
let app;
let job;
const cookies = {};
const TZ = 'Asia/Bangkok';

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
  job = await import('../services/notificationJob.js');
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  // t1 teaches the seeded all-day class (course 1: UNO, Nano, kit) that s1 and s2 attend.
  await app.pool.query("UPDATE timetable SET teacher_id = 't1' WHERE id = 1");
  model.single = () => singleResult(det('QR-code'), det('Arduino-UNO-R3'));
  for (const id of ['s1', 's2', 't1', 'admin']) cookies[id] ??= await app.login(id);
});

const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);

// Scan + borrow a single item; `cls` is the detected class the fake model reports.
const borrow = async (user, token, cls) => {
  model.single = () => singleResult(det('QR-code'), det(cls));
  const scan = await app.request('POST', '/api/reservations/scan-frame/single',
    { qr_text: link(token), image_b64: JPEG_B64, persist_scan: true }, cookies[user]);
  if (scan.status !== 200) return scan;
  return app.request('POST', '/api/reservations',
    { qr_text: link(token), single_scan_id: scan.body.data.single_scan_id }, cookies[user]);
};
const borrowUno = (user = 's1') => borrow(user, TOKENS.uno, 'Arduino-UNO-R3');
const borrowOther = (user = 's1') => borrow(user, TOKENS.other, 'Arduino-Nano-33-BLE-Rev2');
const notes = (userId, type) => q(
  'SELECT type, title, body, data, dedupe_key FROM notifications WHERE user_id = $1 AND ($2::text IS NULL OR type = $2) ORDER BY id',
  [userId, type ?? null],
);
const grant = (userId, { item, lab, from = "NOW() - INTERVAL '10 minutes'", to = "NOW() + INTERVAL '2 hours'" }) => q(
  `INSERT INTO borrow_permissions (user_id, starts_at, ends_at, item_id, lab_id)
   VALUES ($1, ${from}, ${to}, $2, $3) RETURNING id, ends_at`,
  [userId, item ?? null, lab ?? null],
).then((rows) => rows[0]);

// ── Teacher role ─────────────────────────────────────────────────────────────
describe('teacher role', () => {
  test('a directory teacher logs in as teacher, borrows like a student, has no admin access', async () => {
    const login = await app.request('POST', '/api/auth/login', { id: 'teacher2', password: 'any' });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.role, 'teacher');
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await app.request('GET', '/api/reservations/me', null, cookie)).status, 200);
    assert.equal((await app.request('GET', '/api/admin/dashboard', null, cookie)).status, 403);
    assert.equal((await app.request('POST', '/api/auth/login', { id: 'nobody', password: 'x' })).status, 401);
  });

  test('the teacher of a running class can borrow its items, due at the class end', async () => {
    const res = await borrowUno('t1');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.timetable_id, 1);
  });

  test('admin class creation needs a directory teacher', async () => {
    const make = (teacher_id) => app.request('POST', '/api/admin/classes',
      { course_id: 1, day_of_week: 2, start_time: '10:00', end_time: '11:00', teacher_id }, cookies.admin);
    assert.equal((await make(undefined)).status, 400);
    assert.equal((await make('user1')).status, 400);
    const ok = await make('teacher3');
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.teacher_id, 'teacher3');
    const teachers = await app.request('GET', '/api/admin/teachers', null, cookies.admin);
    assert.deepEqual(teachers.body.data.map((t) => t.id), ['teacher1', 'teacher2', 'teacher3']);
  });
});

// ── Borrow rules: class period vs permission window ─────────────────────────
describe('borrow rules', () => {
  test('a class-period borrow is due at the end of that period today (lab time)', async () => {
    const res = await borrowUno();
    assert.equal(res.status, 201);
    const [{ matches }] = await q(
      `SELECT due_at = (((NOW() AT TIME ZONE $2)::date + TIME '23:59:59') AT TIME ZONE $2) AS matches
         FROM reservations WHERE id = $1`, [res.body.data.id, TZ]);
    assert.equal(matches, true);
    assert.equal(res.body.data.permission_id, null);
  });

  test('outside any class, borrowing is refused with request_required', async () => {
    const res = await borrowOther();
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'request_required');
  });

  test('an open item window allows it, due at the window end; the loan shows in /me', async () => {
    const window = await grant('s1', { item: 4 });
    const res = await borrowOther();
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.permission_id, window.id);
    assert.equal(res.body.data.timetable_id, null);
    assert.equal(new Date(res.body.data.due_at).getTime(), new Date(window.ends_at).getTime());
    const me = await app.request('GET', '/api/reservations/me', null, cookies.s1);
    assert.ok(me.body.data.some((r) => r.id === res.body.data.id), 'permission loans are listed');
  });

  test('a lab window covers any unit in that lab', async () => {
    await grant('s1', { lab: 1 });
    assert.equal((await borrowOther()).status, 201);
  });

  test('windows that are expired, not started, for another item, or for someone else do not count', async () => {
    await grant('s1', { item: 4, from: "NOW() - INTERVAL '2 hours'", to: "NOW() - INTERVAL '1 minute'" });
    await grant('s1', { item: 4, from: "NOW() + INTERVAL '1 hour'", to: "NOW() + INTERVAL '2 hours'" });
    await grant('s1', { item: 2 });
    await grant('s2', { item: 4 });
    const res = await borrowOther();
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'request_required');
  });

  test('when both apply, the class period wins', async () => {
    await grant('s1', { item: 1 });
    const res = await borrowUno();
    assert.equal(res.body.data.timetable_id, 1);
    assert.equal(res.body.data.permission_id, null);
  });
});

// ── Overdue ──────────────────────────────────────────────────────────────────
describe('overdue', () => {
  test('overdue means open and past due_at', async () => {
    const { id } = (await borrowUno()).body.data;
    const overdueList = () => app.request('GET', '/api/admin/reservations?status=overdue', null, cookies.admin);
    assert.equal((await overdueList()).body.total, 0);
    await q("UPDATE reservations SET due_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [id]);
    assert.deepEqual((await overdueList()).body.data.map((r) => r.id), [id]);
    const me = await app.request('GET', '/api/reservations/me', null, cookies.s1);
    assert.equal(me.body.data[0].is_overdue, true);
    await q('UPDATE reservations SET actual_return_date = NOW() WHERE id = $1', [id]);
    assert.equal((await overdueList()).body.total, 0, 'returned loans are never overdue');
  });
});

// ── Notifications ────────────────────────────────────────────────────────────
describe('event notifications', () => {
  test('a borrow notifies the borrower, their class teacher and the admin', async () => {
    const { id } = (await borrowUno()).body.data;
    const [mine] = await notes('s1');
    assert.equal(mine.type, 'borrowed');
    assert.equal(mine.data.reservation_id, id);
    assert.deepEqual((await notes('t1')).map((n) => n.type), ['student_borrowed']);
    assert.deepEqual((await notes('admin')).map((n) => n.type), ['admin_borrowed']);
    assert.deepEqual(await notes('s2'), []);
  });

  test('a failed borrow leaves no notification behind (same transaction)', async () => {
    await borrowUno();
    await q('DELETE FROM notifications');
    const second = await borrowUno('s2');
    assert.notEqual(second.status, 201);
    assert.equal((await q('SELECT COUNT(*)::int n FROM notifications'))[0].n, 0);
  });

  test('a late return says so to the borrower and teacher; the admin gets a check task', async () => {
    const { id } = (await borrowUno()).body.data;
    await q("UPDATE reservations SET due_at = NOW() - INTERVAL '5 minutes' WHERE id = $1", [id]);
    const scanId = await returnScan(app, model, cookies.s1, id, link(TOKENS.uno));
    const res = await app.request('PATCH', `/api/reservations/${id}/return`,
      { qr_text: link(TOKENS.uno), single_scan_id: scanId }, cookies.s1);
    assert.equal(res.status, 200);
    const [returned] = await notes('s1', 'returned');
    assert.match(returned.title, /late/);
    assert.equal(returned.data.late, true);
    assert.match((await notes('t1', 'student_returned'))[0].title, /late/);
    const [check] = await notes('admin', 'return_check');
    assert.match(check.body, /late/);
  });

  test('resolving a flagged return tells the borrower; an unflagged one does not', async () => {
    const flagged = (await borrowUno()).body.data;
    const scanId = await returnScan(app, model, cookies.s1, flagged.id, link(TOKENS.uno));
    await app.request('PATCH', `/api/reservations/${flagged.id}/return`,
      { qr_text: link(TOKENS.uno), single_scan_id: scanId }, cookies.s1);
    // New returns are never flagged; one from before that rule still is.
    await q("UPDATE reservations SET return_flag = 'unsure' WHERE id = $1", [flagged.id]);
    assert.equal((await app.request('PATCH', `/api/admin/reservations/${flagged.id}/verify`, {}, cookies.admin)).status, 200);
    const [resolved] = await notes('s1', 'return_resolved');
    assert.equal(resolved.data.approved, true);
    assert.equal((await q('SELECT status FROM item_units WHERE id = $1', [UNITS.uno]))[0].status, 'Available');

    const clean = (await borrowUno('s2')).body.data;
    await q("UPDATE reservations SET actual_return_date = NOW(), return_flag = NULL WHERE id = $1", [clean.id]);
    await app.request('PATCH', `/api/admin/reservations/${clean.id}/report`, {}, cookies.admin);
    assert.deepEqual(await notes('s2', 'return_resolved'), []);
    assert.equal((await q('SELECT status FROM item_units WHERE id = $1', [UNITS.uno]))[0].status, 'Broken');
  });
});

describe('time-based notifications and dedupe', () => {
  test('overdue goes to borrower, teacher and admin once, however often the job runs', async () => {
    const { id } = (await borrowUno()).body.data;
    await q("UPDATE reservations SET due_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [id]);
    const first = await job.runNotificationJob();
    assert.equal(first.overdue, 3);
    const again = await job.runNotificationJob();
    assert.equal(again.overdue, 0);
    assert.equal((await notes('s1', 'overdue')).length, 1);
    assert.equal((await notes('t1', 'student_overdue')).length, 1);
    assert.equal((await notes('admin', 'admin_overdue')).length, 1);
    assert.equal((await notes('s1', 'overdue'))[0].dedupe_key, `overdue:${id}`);
  });

  test('due soon fires once inside the window and not for loans due later', async () => {
    const { id } = (await borrowUno()).body.data;
    await q("UPDATE reservations SET due_at = NOW() + INTERVAL '2 hours' WHERE id = $1", [id]);
    assert.equal((await job.runNotificationJob()).due_soon, 0);
    await q("UPDATE reservations SET due_at = NOW() + INTERVAL '5 minutes' WHERE id = $1", [id]);
    assert.equal((await job.runNotificationJob()).due_soon, 1);
    assert.equal((await job.runNotificationJob()).due_soon, 0);
  });

  test('class in one hour goes to its students and teacher once', async (t) => {
    const [slot] = await q(
      `SELECT EXTRACT(DOW FROM l)::int AS dow, (l + INTERVAL '30 minutes')::time AS starts,
              ((l + INTERVAL '30 minutes')::date = l::date AND (l + INTERVAL '90 minutes')::date = l::date) AS same_day
         FROM (SELECT NOW() AT TIME ZONE $1 AS l) x`, [TZ]);
    if (!slot.same_day) return t.skip('too close to midnight in lab time');
    const [{ id }] = await q(
      `INSERT INTO timetable (course_id, day_of_week, start_time, end_time, teacher_id)
       VALUES (1, $1, $2, $2::time + INTERVAL '1 hour', 't1') RETURNING id`, [slot.dow, slot.starts]);
    await q("INSERT INTO timetable_user (timetable_id, user_id) VALUES ($1, 's2')", [id]);
    const first = await job.runNotificationJob();
    assert.equal(first.class_soon, 2);
    assert.equal((await job.runNotificationJob()).class_soon, 0);
    assert.equal((await notes('s2', 'class_soon')).length, 1);
    assert.equal((await notes('t1', 'class_soon')).length, 1);
    assert.deepEqual(await notes('s1', 'class_soon'), [], 's1 is not in that slot');
  });

  test('dedupe is per user: the same key can reach different users', async () => {
    const { notify } = await import('../services/notifications.js');
    const n = await notify(app.pool, ['s1', 's2', 's1', 'ghost'], {
      type: 'overdue', title: 't', dedupeKey: 'k1',
    });
    assert.equal(n, 2, 'duplicates collapsed, unknown users skipped');
    assert.equal(await notify(app.pool, ['s1'], { type: 'overdue', title: 't', dedupeKey: 'k1' }), 0);
    await assert.rejects(notify(app.pool, ['s1'], { type: 'nope', title: 't' }), /unknown notification type/);
  });
});

describe('notification endpoints', () => {
  test('list, unread count, mark one / all read; only your own', async () => {
    await borrowUno();
    await borrowOther().catch(() => {});
    const list = await app.request('GET', '/api/notifications', null, cookies.s1);
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 1);
    assert.equal(list.body.unread, 1);
    const id = list.body.data[0].id;
    assert.equal((await app.request('GET', '/api/notifications/unread-count', null, cookies.s1)).body.unread, 1);
    assert.equal((await app.request('PATCH', `/api/notifications/${id}/read`, {}, cookies.s2)).status, 404);
    assert.equal((await app.request('PATCH', `/api/notifications/${id}/read`, {}, cookies.s1)).status, 200);
    assert.equal((await app.request('GET', '/api/notifications/unread-count', null, cookies.s1)).body.unread, 0);
    assert.equal((await app.request('GET', '/api/notifications?unread=true', null, cookies.s1)).body.total, 0);
    await app.request('PATCH', '/api/notifications/read-all', {}, cookies.admin);
    assert.equal((await app.request('GET', '/api/notifications/unread-count', null, cookies.admin)).body.unread, 0);
    assert.equal((await app.request('GET', '/api/notifications')).status, 401);
  });
});
