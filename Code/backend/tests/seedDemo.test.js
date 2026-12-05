import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, seed, startFakeModel, startApp } from './helpers/testEnv.js';

let model;
let app;
let seedDemo;
const q = async (sql, params) => (await app.pool.query(sql, params)).rows;

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);   // points config/db.js at the test database
  await seed(app.pool);
  ({ seedDemo } = await import('../scripts/seedDemo.js'));
});

after(async () => {
  await app?.close();
  await model?.close();
});

test('running seed:demo again checks everyone out of the demo class only', async () => {
  const first = await seedDemo();
  const other = (await q("SELECT id FROM timetable WHERE id <> $1 ORDER BY id LIMIT 1", [first.timetableId]))[0];
  await q(`INSERT INTO attendance (user_id, timetable_id, session_date, kiosk_at)
           VALUES ('s1', $1, CURRENT_DATE, NOW()), ('s2', $1, CURRENT_DATE, NOW())`, [first.timetableId]);
  if (other)
    await q("INSERT INTO attendance (user_id, timetable_id, session_date) VALUES ('s1', $1, CURRENT_DATE)", [other.id]);

  const again = await seedDemo();
  assert.equal(again.timetableId, first.timetableId, 'the same demo class, moved to now');
  assert.equal(again.checkedOut, 2);
  assert.equal((await q('SELECT COUNT(*)::int n FROM attendance WHERE timetable_id = $1', [first.timetableId]))[0].n, 0);
  if (other)
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance WHERE timetable_id = $1', [other.id]))[0].n, 1,
      'other classes keep their check-ins');
});
