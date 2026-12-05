import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, seed, startFakeModel, startApp, UNITS } from './helpers/testEnv.js';
import { syncRealDevices, singleItemNames } from '../scripts/realDevices.js';

// Features ported from phu1009/Project-B-Qualcomm-Lab: History scope filter and the
// real-device seed.
let model;
let app;
let cookie;
const q = async (sql, params) => (await app.pool.query(sql, params)).rows;

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
  await seed(app.pool);
  cookie = await app.login('s1');
});

after(async () => {
  await app?.close();
  await model?.close();
});

test('my reservations: active by default, or returned, or all', async () => {
  await q(`INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at)
           VALUES ($1, 's1', 1, NOW())`, [UNITS.uno]);
  await q(`INSERT INTO reservations (item_unit_id, user_id, timetable_id, due_at, actual_return_date)
           VALUES ($1, 's1', 1, NOW(), NOW())`, [UNITS.nano]);
  const ids = async (scope) => {
    const res = await app.request('GET', `/api/reservations/me${scope ? `?scope=${scope}` : ''}`, null, cookie);
    assert.equal(res.status, 200);
    return res.body.data.map((r) => r.item_unit_id);
  };
  assert.deepEqual(await ids(), [UNITS.uno]);
  assert.deepEqual(await ids('returned'), [UNITS.nano]);
  assert.deepEqual(await ids('all'), [UNITS.uno, UNITS.nano], 'open loans first');
  assert.deepEqual(await ids('nonsense'), [UNITS.uno], 'unknown scope falls back to active');
});

test('real-device seed reuses the existing kit and adds one item per model class', async () => {
  const kitsBefore = await q('SELECT id, name FROM items WHERE kit_type_id IS NOT NULL');
  const result = await syncRealDevices(app.pool);
  const kitsAfter = await q('SELECT id, name FROM items WHERE kit_type_id IS NOT NULL');
  assert.deepEqual(kitsAfter, kitsBefore, 'no second kit');
  for (const name of await singleItemNames()) {
    const [row] = await q(`SELECT COUNT(u.id)::int AS units FROM items i
                             LEFT JOIN item_units u ON u.item_id = i.id WHERE i.name = $1 GROUP BY i.id`, [name]);
    assert.ok(row && row.units >= 1, `${name} has a unit`);
  }
  assert.ok(result.items >= 1);
  const again = await syncRealDevices(app.pool);
  assert.deepEqual(again.removed, { items: 0, slots: 0 }, 'safe to run twice');
});
