import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createTestDatabase, seed, startFakeModel, startApp, TOKENS, UNITS, link, JPEG_B64, kitResult,
} from './helpers/testEnv.js';

let model;
let app;
const cookies = {};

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
  for (const id of ['s1', 's2', 'admin']) cookies[id] ??= await app.login(id);
});

const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);
const admin = (url) => app.request('GET', url, null, cookies.admin);

const borrowKit = async (counts) => {
  model.kit = () => kitResult(counts);
  const scan = await app.request('POST', '/api/reservations/scan-frame/kit',
    { kit_unit_id: UNITS.kit, image_b64: JPEG_B64, persist_scan: true }, cookies.s1);
  const res = await app.request('POST', '/api/reservations',
    { kit_unit_id: UNITS.kit, kit_scan_id: scan.body.data.kit_scan_id }, cookies.s1);
  return res.body.data;
};

describe('pending returns for the admin', () => {
  test('flagged returns come first, with checkout and return kit counts side by side', async () => {
    const kitLoan = await borrowKit({ empty: 1, sensor: 4, two: 1 });
    model.kit = () => kitResult({ empty: 0, sensor: 5, two: 1 });   // an extra piece: passes
    const back = await app.request('POST', '/api/reservations/scan-frame/kit',
      { purpose: 'return', reservation_id: kitLoan.id, image_b64: JPEG_B64, persist_scan: true }, cookies.s1);
    const closed = await app.request('PATCH', `/api/reservations/${kitLoan.id}/return`,
      { kit_scan_id: back.body.data.kit_scan_id }, cookies.s1);
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    // New returns are never flagged; one from before that rule still is.
    await q("UPDATE reservations SET return_flag = 'count_mismatch' WHERE id = $1", [kitLoan.id]);

    // An unflagged return, closed earlier, to check the ordering.
    const [{ id: plain }] = await q(
      `INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at, actual_return_date)
       VALUES ($1, 's2', 1, NOW(), NOW() - INTERVAL '1 hour') RETURNING id`, [UNITS.nano]);

    const res = await admin('/api/admin/pending-returns');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((r) => r.id), [kitLoan.id, plain], 'flagged first');
    const row = res.body.data[0];
    assert.equal(row.return_flag, 'count_mismatch');
    assert.deepEqual(
      [row.checkout_empty, row.checkout_sensor, row.checkout_two_sensor],
      [1, 4, 1],
    );
    assert.deepEqual([row.return_empty, row.return_sensor, row.return_two_sensor], [0, 5, 1]);
    assert.equal(res.body.data[1].return_flag, null);
    assert.equal(res.body.data[1].checkout_empty, null, 'single items have no kit counts');
  });

  test('students cannot see it', async () => {
    assert.equal((await app.request('GET', '/api/admin/pending-returns', null, cookies.s1)).status, 403);
  });
});

describe('QR token registration support', () => {
  test('?missing_qr=true lists only units without a sticker', async () => {
    const all = await admin('/api/admin/item-units?limit=50');
    const missing = await admin('/api/admin/item-units?limit=50&missing_qr=true');
    assert.equal(all.body.total, 5);
    assert.deepEqual(missing.body.data.map((u) => u.id), [UNITS.untagged]);
    assert.equal(missing.body.data[0].qr_token, null);
    const saved = await app.request('PUT', `/api/admin/item-units/${UNITS.untagged}/qr-token`,
      { qr: link('Abc12345') }, cookies.admin);
    assert.equal(saved.status, 200);
    assert.equal((await admin('/api/admin/item-units?missing_qr=true')).body.total, 0);
    const dup = await app.request('PUT', `/api/admin/item-units/${UNITS.untagged}/qr-token`,
      { qr: TOKENS.uno }, cookies.admin);
    assert.equal(dup.status, 409);
    assert.match(dup.body.message, /already registered/);
  });
});

describe('lab checklist', () => {
  test('each unit carries its item and lab id (the page builds ITM-xxx-UNT-yyy from them)', async () => {
    const res = await admin('/api/admin/labs/1/checklist');
    assert.equal(res.status, 200);
    const unit = res.body.data.find((u) => u.id === UNITS.untagged);
    assert.deepEqual([unit.item_id, unit.lab_id, unit.item_name], [1, 1, 'Arduino-UNO-R3']);
    assert.ok(res.body.data.every((u) => Number.isInteger(u.item_id)));
  });
});

describe('registered faces list', () => {
  test('admin sees who has a face, newest first; nobody else can', async () => {
    await q("INSERT INTO user_faces (user_id, file_name, created_at) VALUES ('s1', $1, NOW() - INTERVAL '1 day'), ('s2', $2, NOW())",
      [`${crypto.randomUUID()}.jpg`, `${crypto.randomUUID()}.jpg`]);
    const res = await admin('/api/admin/faces');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((f) => [f.user_id, f.role]), [['s2', 'student'], ['s1', 'student']]);
    assert.equal((await app.request('GET', '/api/admin/faces', null, cookies.s1)).status, 403);
  });
});
