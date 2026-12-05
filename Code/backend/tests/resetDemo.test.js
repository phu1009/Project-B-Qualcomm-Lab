import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDatabase, seed, startFakeModel, startApp, UNITS } from './helpers/testEnv.js';
import { resetDemoData, emptyDir, ACTIVITY_TABLES } from '../scripts/resetDemo.js';

let model;
let app;
const q = async (sql, params) => (await app.pool.query(sql, params)).rows;

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
  await seed(app.pool);
});

after(async () => {
  await app?.close();
  await model?.close();
});

test('reset clears activity and non-admin users, frees units, keeps the setup data', async () => {
  await q(`INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at)
           VALUES ($1, 's1', 1, NOW())`, [UNITS.uno]);
  await q(`INSERT INTO notifications (user_id, type, title, body) VALUES ('s1', 'test', 't', 'b')`);
  await q(`INSERT INTO feedback (user_id, content) VALUES ('s2', 'hi')`);
  await q(`UPDATE item_units SET status = 'Borrowed' WHERE id = $1`, [UNITS.uno]);
  await q(`UPDATE item_units SET status = 'Needs Checking' WHERE id = $1`, [UNITS.nano]);
  await q(`UPDATE item_units SET status = 'Broken' WHERE id = $1`, [UNITS.kit]);
  const setupBefore = await q(`SELECT (SELECT COUNT(*) FROM items)::int items, (SELECT COUNT(*) FROM labs)::int labs,
    (SELECT COUNT(*) FROM timetable_user)::int class_lists, (SELECT COUNT(*) FROM roles)::int roles`);

  const result = await resetDemoData(app.pool);

  assert.equal(result.counts.reservations, 1);
  assert.deepEqual(result.deletedUsers, ['s1', 's2', 't1']);
  assert.equal(result.unitsFreed, 2);
  for (const t of ACTIVITY_TABLES)
    assert.equal((await q(`SELECT COUNT(*)::int n FROM ${t}`))[0].n, 0, t);
  assert.deepEqual((await q('SELECT id FROM users')).map((r) => r.id), ['admin']);
  const status = Object.fromEntries((await q('SELECT id, status FROM item_units')).map((r) => [r.id, r.status]));
  assert.equal(status[UNITS.uno], 'Available');
  assert.equal(status[UNITS.nano], 'Available');
  assert.equal(status[UNITS.kit], 'Broken', 'a broken unit stays broken');
  assert.equal((await q('SELECT qr_token FROM item_units WHERE id = $1', [UNITS.uno]))[0].qr_token, 'UNO00001');
  const setupAfter = await q(`SELECT (SELECT COUNT(*) FROM items)::int items, (SELECT COUNT(*) FROM labs)::int labs,
    (SELECT COUNT(*) FROM timetable_user)::int class_lists, (SELECT COUNT(*) FROM roles)::int roles`);
  assert.deepEqual(setupAfter, setupBefore);

  const again = await resetDemoData(app.pool);
  assert.deepEqual(again.deletedUsers, [], 'running it twice is harmless');
});

test('emptyDir removes files only and copes with a missing folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-a-reset-'));
  fs.writeFileSync(path.join(dir, 'a.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'b.pdf'), 'x');
  fs.mkdirSync(path.join(dir, 'keep'));
  assert.equal(emptyDir(dir), 2);
  assert.deepEqual(fs.readdirSync(dir), ['keep']);
  assert.equal(emptyDir(path.join(dir, 'missing')), 0);
});
