import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createTestDatabase, seed, startFakeModel, startApp, KIOSK_KEY,
} from './helpers/testEnv.js';

let model;
let app;
const cookies = {};
const TZ = 'Asia/Bangkok';
const KIOSK = { 'X-Kiosk-Key': KIOSK_KEY };
const FRAME = Buffer.alloc(300, 7).toString('base64');
const FILES = { s1: `${crypto.randomUUID()}.jpg`, s2: `${crypto.randomUUID()}.jpg`, t1: `${crypto.randomUUID()}.jpg` };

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
  for (const [user, file] of Object.entries(FILES))
    await app.pool.query('INSERT INTO user_faces (user_id, file_name) VALUES ($1, $2)', [user, file]);
  matchAs('s1');
  for (const id of ['s1', 's2', 't1', 'admin']) cookies[id] ??= await app.login(id);
});

const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);
const matchAs = (user) => {
  model.faceIdentify = () => ({
    match: FILES[user], distance: 0.2, second_distance: 0.7, threshold: 0.5, margin: 0.08, reason: null,
  });
};
const noMatch = (reason = 'no_match') => {
  model.faceIdentify = () => ({ match: null, distance: 0.6, second_distance: 0.65, threshold: 0.5, margin: 0.08, reason });
};
const identify = async (headers = KIOSK) => {
  const res = await app.request('POST', '/api/kiosk/identify', { image_b64: FRAME }, null, headers);
  return res.status === 200 ? res.body.data : res;
};
const checkIn = (who, qr) => app.request('POST', '/api/attendance/check-in', { qr_text: qr }, cookies[who]);

// A class slot (course 1) starting `offset` minutes from now in lab time, with s2
// enrolled and t1 teaching. Returns null when it would cross midnight.
const slotStartingIn = async (offset) => {
  const [slot] = await q(
    `SELECT EXTRACT(DOW FROM l + make_interval(mins => $2))::int AS dow,
            (l + make_interval(mins => $2))::time AS starts,
            ((l + make_interval(mins => $2))::date = l::date
             AND (l + make_interval(mins => $2 + 60))::date = l::date) AS same_day
       FROM (SELECT NOW() AT TIME ZONE $1 AS l) x`, [TZ, offset]);
  if (!slot.same_day) return null;
  const [{ id }] = await q(
    `INSERT INTO timetable (course_id, day_of_week, start_time, end_time, teacher_id)
     VALUES (1, $1, $2, $2::time + INTERVAL '60 minutes', 't1') RETURNING id`, [slot.dow, slot.starts]);
  await q("INSERT INTO timetable_user (timetable_id, user_id) VALUES ($1, 's2')", [id]);
  return id;
};

describe('kiosk identify', () => {
  test('needs the kiosk key', async () => {
    assert.equal((await identify({})).status, 401);
    assert.equal((await identify({ 'X-Kiosk-Key': 'wrong' })).status, 401);
  });

  test('identified but no open class: says so and makes no code', async (t) => {
    if (!(await slotStartingIn(90))) return t.skip('near midnight in lab time');
    matchAs('s2');
    const result = await identify();
    assert.deepEqual([result.status, result.user_id, result.qr], ['no_class', 's2', undefined]);
    assert.equal(result.message, 'No class check-in is open for you right now.');
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance_tokens'))[0].n, 0);
  });
});

describe('check-in window (10 min before to 20 min after the start)', () => {
  for (const [offset, open] of [[5, true], [-15, true], [15, false], [-25, false]]) {
    test(`a class starting ${offset > 0 ? `in ${offset}` : `${-offset} min ago`}: ${open ? 'open' : 'closed'}`, async (t) => {
      if (!(await slotStartingIn(offset))) return t.skip('near midnight in lab time');
      matchAs('s2');
      assert.equal((await identify()).status, open ? 'ok' : 'no_class');
    });
  }

  test("the class's teacher can check in too", async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matchAs('t1');
    const result = await identify();
    assert.equal(result.status, 'ok');
    assert.equal((await checkIn('t1', result.qr)).status, 201);
  });
});

describe('single-use QR token', () => {
  test('the QR carries only a random token; the server keeps its hash', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matchAs('s2');
    const { qr, expires_at: expires } = await identify();
    assert.match(qr, /^ATT:[A-Za-z0-9_-]{43}$/);
    assert.ok(!qr.includes('s2'));
    const [row] = await q('SELECT token_hash, user_id FROM attendance_tokens');
    assert.equal(row.token_hash, crypto.createHash('sha256').update(qr.slice(4)).digest('hex'));
    assert.notEqual(row.token_hash, qr.slice(4));
    const seconds = (new Date(expires) - Date.now()) / 1000;
    assert.ok(seconds > 50 && seconds <= 61, `expires in ~60 s, got ${seconds}`);
  });

  test('only its owner can redeem it, once, before it expires', async (t) => {
    const slot = await slotStartingIn(0);
    if (!slot) return t.skip('near midnight in lab time');
    matchAs('s2');
    const { qr } = await identify();
    assert.equal((await checkIn('s1', qr)).status, 403, "someone else's code");
    const ok = await checkIn('s2', qr);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const [row] = await q('SELECT user_id, timetable_id, session_date, kiosk_at FROM attendance');
    assert.equal(row.user_id, 's2');
    assert.equal(row.timetable_id, slot);
    assert.ok(row.session_date && row.kiosk_at);
    assert.equal((await q("SELECT COUNT(*)::int n FROM notifications WHERE user_id = 's2' AND type = 'attendance_recorded'"))[0].n, 1);
    assert.equal((await checkIn('s2', qr)).status, 409, 'single use');
  });

  test('an expired code is refused', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matchAs('s2');
    const { qr } = await identify();
    await q("UPDATE attendance_tokens SET expires_at = NOW() - INTERVAL '1 second'");
    const res = await checkIn('s2', qr);
    assert.equal(res.status, 410);
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance'))[0].n, 0);
  });

  test('garbage and unknown codes are refused', async () => {
    assert.equal((await checkIn('s2', 'i:12')).status, 400);
    assert.equal((await checkIn('s2', 'ATT:short')).status, 400);
    assert.equal((await checkIn('s2', `ATT:${crypto.randomBytes(32).toString('base64url')}`)).status, 404);
    assert.equal((await app.request('POST', '/api/attendance/check-in', { qr_text: 'ATT:x' })).status, 401);
  });
});

describe('one check-in per person per class session', () => {
  test('a second code for the same session cannot add a second row', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matchAs('s2');
    const first = await identify();
    const second = await identify();
    assert.equal((await checkIn('s2', first.qr)).status, 201);
    const again = await checkIn('s2', second.qr);
    assert.equal(again.status, 409);
    assert.equal(again.body.message, 'Already checked in');
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance'))[0].n, 1);
  });

  test('after checking in, the kiosk says "Already checked in" and makes no code', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matchAs('s2');
    await checkIn('s2', (await identify()).qr);
    const tokensBefore = (await q('SELECT COUNT(*)::int n FROM attendance_tokens'))[0].n;
    const result = await identify();
    assert.deepEqual([result.status, result.message, result.qr], ['already', 'Already checked in.', undefined]);
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance_tokens'))[0].n, tokensBefore);
  });
});

describe('failures and suspicious cases', () => {
  const alerts = () => q("SELECT title FROM notifications WHERE user_id = 'admin' AND type = 'face_alert' ORDER BY id");

  test('no match or ambiguous asks to retry; 3 in a row alert the admin once per streak', async () => {
    noMatch();
    assert.equal((await identify()).status, 'retry');
    noMatch('ambiguous');
    await identify();
    assert.equal((await alerts()).length, 0);
    noMatch();
    await identify();
    assert.deepEqual((await alerts()).map((a) => a.title), ['Repeated failed face check-ins']);
    await identify();
    assert.equal((await alerts()).length, 1, 'same streak, no repeat');
    matchAs('s1');
    await identify(); // a success ends the streak
    noMatch();
    await identify(); await identify(); await identify();
    assert.equal((await alerts()).length, 2, 'a new streak alerts again');
  });

  test('old failures (over 10 minutes) do not count towards a streak', async () => {
    noMatch();
    await identify(); await identify();
    await q("UPDATE kiosk_events SET created_at = NOW() - INTERVAL '11 minutes'");
    await identify();
    assert.equal((await alerts()).length, 0);
  });

  test('an anti-spoofing hit is rejected and alerts the admin', async () => {
    model.faceIdentify = () => ({ status: 422, body: { detail: { reason: 'spoof', message: 'This looks like a photo or a screen.' } } });
    const result = await identify();
    assert.deepEqual([result.status, result.reason], ['rejected', 'spoof']);
    assert.deepEqual((await alerts()).map((a) => a.title), ['Possible spoofing at the kiosk']);
  });

  test('no face in the frame is a plain rejection, not a failure', async () => {
    model.faceIdentify = () => ({ status: 422, body: { detail: { reason: 'no_face', message: 'No face found.' } } });
    for (let i = 0; i < 4; i += 1) assert.equal((await identify()).status, 'rejected');
    assert.equal((await alerts()).length, 0);
  });

  test('a match whose face file has no account behind it is treated as no match', async () => {
    model.faceIdentify = () => ({ match: `${crypto.randomUUID()}.jpg`, distance: 0.1, second_distance: 0.9, threshold: 0.5, margin: 0.08, reason: null });
    assert.equal((await identify()).status, 'retry');
  });
});
