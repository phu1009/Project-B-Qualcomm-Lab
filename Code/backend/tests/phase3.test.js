import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  createTestDatabase, seed, startFakeModel, startApp, PASSWORD,
  TOKENS, UNITS, link, JPEG_B64, singleResult, det, returnScan,
} from './helpers/testEnv.js';

let model;
let app;
let cookies = {};
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2048, 0x20), Buffer.from('\n%%EOF\n')]);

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
  // Directory teachers with accounts: teacher1 (teaches the all-day class s1/s2
  // attend, so busy today) and teacher2 (free). teacher3 has never logged in.
  const hash = await bcrypt.hash(PASSWORD, 4);
  await app.pool.query(
    "INSERT INTO users (id, password_hash, role_id) VALUES ('teacher1', $1, 3), ('teacher2', $1, 3)", [hash]);
  await app.pool.query("UPDATE timetable SET teacher_id = 'teacher1' WHERE id = 1");
  delete process.env.REQUEST_PDF_MAX_MB;
  cookies = {};
  for (const id of ['s1', 's2', 't1', 'teacher1', 'teacher2', 'admin']) cookies[id] = await app.login(id);
});

const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);
const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
const NOW_WINDOW = { starts_at: at(-5), ends_at: at(120) };
const send = (who, body) => app.request('POST', '/api/requests', { ...NOW_WINDOW, ...body }, cookies[who]);
const decide = (who, id, decision, reason) =>
  app.request('PATCH', `/api/requests/${id}/decision`, { decision, reason }, cookies[who]);
const notes = (userId, type) => q(
  'SELECT type, title, body, data FROM notifications WHERE user_id = $1 AND type = $2 ORDER BY id', [userId, type]);
const upload = async (who, body = PDF, type = 'application/pdf') => {
  const res = await fetch(`${app.base}/api/requests/attachments?name=review.pdf`, {
    method: 'POST', headers: { 'Content-Type': type, Cookie: cookies[who] }, body,
  });
  return { status: res.status, body: await res.json() };
};
const borrowOther = async (who = 's1') => {
  model.single = () => singleResult(det('QR-code'), det('Arduino-Nano-33-BLE-Rev2'));
  const scan = await app.request('POST', '/api/reservations/scan-frame/single',
    { qr_text: link(TOKENS.other), image_b64: JPEG_B64, persist_scan: true }, cookies[who]);
  if (scan.status !== 200) return scan;
  return app.request('POST', '/api/reservations',
    { qr_text: link(TOKENS.other), single_scan_id: scan.body.data.single_scan_id }, cookies[who]);
};

// ── Free teachers ────────────────────────────────────────────────────────────
describe('free teachers', () => {
  test('free teachers come first; busy and never-logged-in ones are marked', async () => {
    const res = await app.request('GET',
      `/api/requests/free-teachers?starts_at=${encodeURIComponent(NOW_WINDOW.starts_at)}&ends_at=${encodeURIComponent(NOW_WINDOW.ends_at)}`,
      null, cookies.s1);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, [
      { id: 'teacher2', has_account: true, busy: false },
      { id: 'teacher3', has_account: false, busy: false },
      { id: 'teacher1', has_account: true, busy: true },
    ]);
  });
});

// ── Approval flow ────────────────────────────────────────────────────────────
describe('student lab-usage request', () => {
  test('needs the chosen free teacher AND the admin; approval creates a lab window that allows borrowing', async () => {
    assert.equal((await send('s1', { kind: 'lab_usage', lab_id: 1, chosen_teacher_id: 'teacher1' })).status, 400, 'busy teacher');
    assert.equal((await send('s1', { kind: 'lab_usage', lab_id: 1, chosen_teacher_id: 'teacher3' })).status, 400, 'no account');
    const created = await send('s1', { kind: 'lab_usage', lab_id: 1, chosen_teacher_id: 'teacher2', note: 'project work' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.data.id;
    assert.deepEqual(created.body.data.approvals.map((a) => [a.role, a.approver_id, a.status]),
      [['teacher', 'teacher2', 'pending'], ['admin', null, 'pending']]);
    assert.equal((await notes('teacher2', 'new_request')).length, 1);
    assert.equal((await notes('admin', 'new_request')).length, 1);

    const queue = await app.request('GET', '/api/requests/to-approve', null, cookies.teacher2);
    assert.deepEqual(queue.body.data.map((r) => r.id), [id]);
    assert.equal((await app.request('GET', '/api/requests/to-approve', null, cookies.teacher1)).body.total, 0);
    assert.equal((await decide('s2', id, 'approve')).status, 403, 'students cannot decide');
    assert.equal((await decide('teacher1', id, 'approve')).status, 403, 'not this request\'s approver');

    assert.equal((await borrowOther()).body.code, 'request_required', 'nothing granted yet');
    const half = await decide('admin', id, 'approve');
    assert.equal(half.body.data.status, 'pending', 'still waiting for the teacher');
    assert.equal((await decide('admin', id, 'approve')).status, 409, 'admin step already decided');
    const done = await decide('teacher2', id, 'approve');
    assert.equal(done.body.data.status, 'approved');
    const [perm] = await q('SELECT user_id, lab_id, item_id FROM borrow_permissions WHERE id = $1', [done.body.data.permission_id]);
    assert.deepEqual(perm, { user_id: 's1', lab_id: 1, item_id: null });
    assert.equal((await notes('s1', 'request_approved')).length, 1);

    const borrowed = await borrowOther();
    assert.equal(borrowed.status, 201, JSON.stringify(borrowed.body));
    assert.equal(borrowed.body.data.permission_id, done.body.data.permission_id);
  });

  test('a denial needs a reason, ends the request and tells the requester why', async () => {
    const { body } = await send('s1', { kind: 'lab_usage', lab_id: 1, chosen_teacher_id: 'teacher2' });
    assert.equal((await decide('teacher2', body.data.id, 'deny')).status, 400);
    assert.equal((await decide('teacher2', body.data.id, 'deny', '   ')).status, 400);
    const denied = await decide('teacher2', body.data.id, 'deny', 'I am not in the lab then');
    assert.equal(denied.body.data.status, 'denied');
    const [note] = await notes('s1', 'request_denied');
    assert.match(note.body, /not in the lab then/);
    assert.equal((await decide('admin', body.data.id, 'approve')).status, 409, 'nothing more to decide');
    assert.equal((await q('SELECT COUNT(*)::int n FROM borrow_permissions'))[0].n, 0);
  });
});

describe('student borrow requests', () => {
  test('coursework: the class teacher AND the admin, only for your own class', async () => {
    const [{ id: otherClass }] = await q(
      "INSERT INTO timetable (course_id, day_of_week, start_time, end_time, teacher_id) VALUES (1, 1, '08:00', '09:00', 'teacher2') RETURNING id");
    assert.equal((await send('s1', { kind: 'borrow', borrow_type: 'coursework', item_id: 4, timetable_id: otherClass })).status, 400);
    const { body } = await send('s1', { kind: 'borrow', borrow_type: 'coursework', item_id: 4, timetable_id: 1 });
    assert.deepEqual(body.data.approvals.map((a) => [a.role, a.approver_id]), [['teacher', 'teacher1'], ['admin', null]]);
    assert.equal((await decide('teacher2', body.data.id, 'approve')).status, 403);
    await decide('teacher1', body.data.id, 'approve');
    const done = await decide('admin', body.data.id, 'approve');
    assert.equal(done.body.data.status, 'approved');
    const [perm] = await q('SELECT item_id, lab_id FROM borrow_permissions');
    assert.deepEqual(perm, { item_id: 4, lab_id: null });
  });

  test('extracurricular: no teacher involved; the admin decides', async () => {
    const { body } = await send('s1', { kind: 'borrow', borrow_type: 'extracurricular', item_id: 4 });
    assert.deepEqual(body.data.approvals.map((a) => a.role), ['admin']);
    assert.equal(body.data.chosen_teacher_id, null);
    assert.deepEqual(await notes('teacher2', 'new_request'), [], 'no teacher is told');
    // An old app still sending a teacher: ignored, nobody is told.
    const old = await send('s1', { kind: 'borrow', borrow_type: 'extracurricular', item_id: 4, chosen_teacher_id: 'teacher2' });
    assert.equal(old.body.data.chosen_teacher_id, null);
    assert.deepEqual(await notes('teacher2', 'new_request'), []);
    assert.equal((await decide('teacher2', body.data.id, 'approve')).status, 403);
    assert.equal((await decide('admin', body.data.id, 'approve')).body.data.status, 'approved');
  });

  test('personal: needs a YouTube demo link and your own unused PDF; admin decides', async () => {
    const pdf = await upload('s1');
    assert.equal(pdf.status, 201, JSON.stringify(pdf.body));
    const base = { kind: 'borrow', borrow_type: 'personal', item_id: 4, attachment_id: pdf.body.data.id };
    assert.equal((await send('s1', { ...base, video_url: 'https://vimeo.com/123' })).status, 400);
    assert.equal((await send('s1', { ...base, video_url: 'http://youtube.com/watch?v=x' })).status, 400, 'https only');
    assert.equal((await send('s2', { ...base, video_url: 'https://youtu.be/abc' })).status, 400, "someone else's PDF");
    const ok = await send('s1', { ...base, video_url: 'https://www.youtube.com/watch?v=abc' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.data.approvals.map((a) => a.role), ['admin']);
    assert.equal(ok.body.data.attachment_name, 'review.pdf');
    assert.equal((await send('s1', { ...base, video_url: 'https://youtu.be/abc' })).status, 400, 'PDF already used');

    const download = (who) => fetch(`${app.base}/api/requests/${ok.body.data.id}/attachment`, { headers: { Cookie: cookies[who] } });
    const mine = await download('s1');
    assert.equal(mine.status, 200);
    assert.equal(mine.headers.get('content-type'), 'application/pdf');
    assert.match(mine.headers.get('content-disposition'), /^attachment;/);
    assert.equal(Buffer.from(await mine.arrayBuffer()).compare(PDF), 0);
    assert.equal((await download('admin')).status, 200);
    assert.equal((await download('s2')).status, 404, 'other students cannot see it');
    assert.equal((await download('teacher2')).status, 404);
  });

  test('uploads must be real PDFs within the configured 5-10 MB limit', async () => {
    assert.equal((await upload('s1', Buffer.from('not a pdf at all'))).status, 400);
    assert.equal((await upload('s1', PDF, 'image/png')).status, 400, 'wrong content type');
    process.env.REQUEST_PDF_MAX_MB = '5';
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)]);
    assert.equal((await upload('s1', big)).status, 413);
    process.env.REQUEST_PDF_MAX_MB = '2'; // below the floor: treated as 5
    assert.equal((await upload('s1', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(3 * 1024 * 1024)]))).status, 201);
  });
});

describe('teacher requests and the rest', () => {
  test('a teacher borrow outside class needs only the admin', async () => {
    const { body, status } = await send('t1', { kind: 'borrow', item_id: 4 });
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.data.borrow_type, 'teacher');
    assert.deepEqual(body.data.approvals.map((a) => a.role), ['admin']);
    assert.equal((await send('t1', { kind: 'lab_usage', lab_id: 1 })).body.data.approvals.length, 1);
  });

  test('the requester can cancel while pending; decisions then fail', async () => {
    const { body } = await send('s1', { kind: 'borrow', borrow_type: 'extracurricular', item_id: 4 });
    assert.equal((await app.request('PATCH', `/api/requests/${body.data.id}/cancel`, {}, cookies.s2)).status, 404);
    assert.equal((await app.request('PATCH', `/api/requests/${body.data.id}/cancel`, {}, cookies.s1)).body.data.status, 'cancelled');
    assert.equal((await decide('admin', body.data.id, 'approve')).status, 409);
  });

  test('a request whose time has passed cannot be approved', async () => {
    const { body } = await send('t1', { kind: 'borrow', item_id: 4 });
    await q("UPDATE requests SET starts_at = NOW() - INTERVAL '2 hours', ends_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [body.data.id]);
    assert.equal((await decide('admin', body.data.id, 'approve')).status, 409);
    assert.equal((await q('SELECT status FROM requests WHERE id = $1', [body.data.id]))[0].status, 'pending', 'rolled back');
  });

  test('bad windows are rejected', async () => {
    assert.equal((await send('t1', { kind: 'borrow', item_id: 4, starts_at: at(60), ends_at: at(30) })).status, 400);
    assert.equal((await send('t1', { kind: 'borrow', item_id: 4, starts_at: at(60), ends_at: at(60 * 24 * 20) })).status, 400);
    assert.equal((await send('t1', { kind: 'borrow', item_id: 4, starts_at: at(-120), ends_at: at(-60) })).status, 400);
    assert.equal((await send('t1', { kind: 'borrow', item_id: 4, starts_at: 'soon' })).status, 400);
  });

  test('students only see their own requests', async () => {
    await send('s1', { kind: 'borrow', borrow_type: 'extracurricular', item_id: 4 });
    assert.equal((await app.request('GET', '/api/requests/me', null, cookies.s1)).body.total, 1);
    assert.equal((await app.request('GET', '/api/requests/me', null, cookies.s2)).body.total, 0);
    const [{ id }] = await q('SELECT id FROM requests');
    assert.equal((await app.request('GET', `/api/requests/${id}`, null, cookies.s2)).status, 404);
    assert.equal((await app.request('GET', `/api/requests/${id}`, null, cookies.teacher2)).status, 404, 'no teacher involved');
  });
});

// ── Watch list ───────────────────────────────────────────────────────────────
describe('watch list', () => {
  const catalogItem = async (who, itemId) =>
    (await app.request('GET', '/api/items/catalog', null, cookies[who])).body.data.find((i) => i.id === itemId);
  const watch = (who, itemId) => app.request('POST', `/api/items/${itemId}/watch`, {}, cookies[who]);

  test('only out-of-stock items can be watched; every watcher is told once when the admin makes a unit Available', async () => {
    assert.equal((await watch('s1', 4)).status, 409, 'available now');
    await q("UPDATE item_units SET status = 'Broken' WHERE id = $1", [UNITS.other]);
    assert.equal((await catalogItem('s1', 4)).available_units, 0);
    assert.equal((await watch('s1', 4)).status, 201);
    assert.equal((await watch('s1', 4)).status, 201, 'idempotent');
    assert.equal((await watch('s2', 4)).status, 201);
    assert.equal((await catalogItem('s1', 4)).watching, true);

    const fixed = await app.request('PATCH', `/api/admin/item-units/${UNITS.other}`, { status: 'Available' }, cookies.admin);
    assert.equal(fixed.status, 200);
    assert.equal((await notes('s1', 'item_available')).length, 1);
    assert.equal((await notes('s2', 'item_available')).length, 1);
    assert.equal((await catalogItem('s1', 4)).watching, false, 'watch used up');

    await app.request('PATCH', `/api/admin/item-units/${UNITS.other}`, { status: 'Broken' }, cookies.admin);
    await app.request('PATCH', `/api/admin/item-units/${UNITS.other}`, { status: 'Available' }, cookies.admin);
    assert.equal((await notes('s1', 'item_available')).length, 1, 'not told again without a new watch');
  });

  test('approving a returned unit tells the item\'s watchers', async () => {
    await q("UPDATE item_units SET status = 'Broken' WHERE id = $1", [UNITS.untagged]); // the other UNO
    model.single = () => singleResult(det('QR-code'), det('Arduino-UNO-R3'));
    const scan = await app.request('POST', '/api/reservations/scan-frame/single',
      { qr_text: link(TOKENS.uno), image_b64: JPEG_B64, persist_scan: true }, cookies.s1);
    const loan = await app.request('POST', '/api/reservations',
      { qr_text: link(TOKENS.uno), single_scan_id: scan.body.data.single_scan_id }, cookies.s1);
    assert.equal(loan.status, 201);
    assert.equal((await watch('s2', 1)).status, 201);
    const scanId = await returnScan(app, model, cookies.s1, loan.body.data.id, link(TOKENS.uno));
    await app.request('PATCH', `/api/reservations/${loan.body.data.id}/return`,
      { qr_text: link(TOKENS.uno), single_scan_id: scanId }, cookies.s1);
    assert.equal((await notes('s2', 'item_available')).length, 0, 'not before the admin check');
    await app.request('PATCH', `/api/admin/reservations/${loan.body.data.id}/verify`, {}, cookies.admin);
    assert.equal((await notes('s2', 'item_available')).length, 1);
  });

  test('unwatch removes the active watch', async () => {
    await q("UPDATE item_units SET status = 'Broken' WHERE id = $1", [UNITS.other]);
    await watch('s1', 4);
    await app.request('DELETE', '/api/items/4/watch', null, cookies.s1);
    assert.equal((await catalogItem('s1', 4)).watching, false);
    await app.request('PATCH', `/api/admin/item-units/${UNITS.other}`, { status: 'Available' }, cookies.admin);
    assert.equal((await notes('s1', 'item_available')).length, 0);
  });
});
