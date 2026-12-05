import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createTestDatabase, seed, startFakeModel, startApp, faceCheckResult, PNG_DATA_URL, KIOSK_KEY,
} from './helpers/testEnv.js';

let model;
let app;
let storage;
let adminCookie;
let studentCookie;
let defaultLiveness;
const KIOSK = { 'X-Kiosk-Key': KIOSK_KEY };

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  defaultLiveness = model.faceLiveness;
  app = await startApp(model.url);
  storage = await import('../services/faceStorage.js');
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  fs.rmSync(storage.faceStorageDir(), { recursive: true, force: true });
  model.faceCheck = () => faceCheckResult();
  model.faceIndexAdd = () => ({ indexed: 1 });
  model.faceLiveness = defaultLiveness;
  adminCookie ??= await app.login('admin');
  studentCookie ??= await app.login('s1');
});

// user1 / teacher2 are directory people; the seeded test DB has no account for them yet.
const newChallenge = async () => (await app.request('POST', '/api/kiosk/challenge', null, null, KIOSK)).body.data;
// One frame per pose; `frameFor(pose)` picks each frame.
const capture = async (frameFor = () => PNG_DATA_URL, headers = KIOSK) => {
  const { challenge_id, poses } = await newChallenge();
  return app.request('POST', '/api/auth/face/capture', { challenge_id, frames: poses.map(frameFor) }, null, headers);
};
const submit = (user_id, faceToken, mode = 'face-registration', headers = KIOSK) =>
  app.request('POST', '/api/auth/face/verify', { user_id, faceToken, mode }, null, headers);
const register = async (userId = 'user1') => submit(userId, (await capture()).body.token);
const listDir = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const storedFiles = () => listDir(storage.faceStorageDir()).filter((n) => n.endsWith('.jpg'));
const tempFiles = () => listDir(path.join(storage.faceStorageDir(), 'tmp'));
const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);

describe('kiosk key', () => {
  test('registration endpoints refuse a missing or wrong key', async () => {
    assert.equal((await capture(undefined, {})).status, 401);
    assert.equal((await capture(undefined, { 'X-Kiosk-Key': 'nope' })).status, 401);
    assert.equal((await app.request('POST', '/api/kiosk/challenge')).status, 401);
    assert.equal((await app.request('POST', '/api/auth/face/check-student',
      { id: 'user1', mode: 'face-registration' })).status, 401);
    assert.equal((await capture()).status, 200);
  });
});

describe('face registration', () => {
  test('a directory student is registered under a server-generated name and indexed', async () => {
    const res = await register('user1');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.indexed, true);
    assert.equal(model.lastPath, '/face/index/add');
    const rows = await q('SELECT user_id, file_name FROM user_faces');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, 'user1');
    assert.match(rows[0].file_name, /^[0-9a-f-]{36}\.jpg$/);
    assert.equal(model.lastBody.reference_file, rows[0].file_name);
    assert.deepEqual(storedFiles(), [rows[0].file_name]);
    assert.deepEqual(tempFiles(), [], 'temp capture moved, not copied');
  });

  test('someone who never logged in gets an account whose first login sets the password', async () => {
    await register('teacher2');
    const [account] = await q(`SELECT u.password_hash, r.name AS role FROM users u
                                JOIN roles r ON r.id = u.role_id WHERE u.id = 'teacher2'`);
    assert.deepEqual(account, { password_hash: '', role: 'teacher' });
    const first = await app.request('POST', '/api/auth/login', { id: 'teacher2', password: 'chosen-at-first-login' });
    assert.equal(first.status, 200);
    assert.equal((await app.request('POST', '/api/auth/login', { id: 'teacher2', password: 'something else' })).status, 401);
    assert.equal((await app.request('POST', '/api/auth/login', { id: 'teacher2', password: 'chosen-at-first-login' })).status, 200);
  });

  test('only directory students and teachers can be registered', async () => {
    const check = (id) => app.request('POST', '/api/auth/face/check-student',
      { id, mode: 'face-registration' }, null, KIOSK);
    assert.equal((await check('user5')).status, 200);
    assert.equal((await check('teacher3')).body.role, 'teacher');
    assert.equal((await check('admin')).status, 404, 'admin is not a borrower in the directory');
    assert.equal((await check('nobody')).status, 404);
    assert.equal((await register('nobody')).status, 404);
    assert.deepEqual(tempFiles(), [], 'refused capture discarded');
  });

  test('an existing face is never replaced at the kiosk', async () => {
    await register('user1');
    const first = storedFiles();
    const again = await register('user1');
    assert.equal(again.status, 409);
    assert.match(again.body.message, /lab admin/);
    assert.deepEqual(storedFiles(), first);
    const check = await app.request('POST', '/api/auth/face/check-student',
      { id: 'user1', mode: 'face-registration' }, null, KIOSK);
    assert.equal(check.status, 409);
  });

  test('after the admin clears it, the person can register again', async () => {
    await register('user1');
    assert.equal((await app.request('DELETE', '/api/admin/users/user1/face', null, studentCookie)).status, 403);
    const cleared = await app.request('DELETE', '/api/admin/users/user1/face', null, adminCookie);
    assert.equal(cleared.status, 200);
    assert.equal(model.lastPath, '/face/index/remove');
    assert.deepEqual(storedFiles(), []);
    assert.equal((await register('user1')).status, 200);
  });

  test('a rejected face (no face, several, too small, spoof) is discarded with its message', async () => {
    for (const reason of ['no_face', 'multiple_faces', 'face_too_small', 'spoof']) {
      model.faceCheck = () => faceCheckResult(reason);
      const res = await capture();
      assert.equal(res.status, 422, reason);
      assert.equal(res.body.message, `fake ${reason} message`);
    }
    assert.equal((await q('SELECT COUNT(*)::int n FROM user_faces'))[0].n, 0);
    assert.deepEqual(storedFiles(), []);
    assert.deepEqual(tempFiles(), []);
  });

  test('if the face service cannot index it right now, the face is still saved', async () => {
    model.faceIndexAdd = () => ({ status: 500, body: { detail: 'boom' } });
    const res = await register();
    assert.equal(res.status, 200);
    assert.equal(res.body.indexed, false);
    assert.equal(storedFiles().length, 1);
  });

  test('capture only accepts images', async () => {
    assert.equal((await capture(() => 'data:text/plain;base64,aGVsbG8=')).status, 400);
    assert.equal((await capture(() => 'not a data url')).status, 400);
    assert.equal((await capture(() => 'data:image/png;base64,')).status, 400);
  });

  test('face service down is a 503, not a silent pass', async () => {
    const saved = process.env.FACE_API_URL;
    process.env.FACE_API_URL = 'http://127.0.0.1:9';
    try {
      assert.equal((await capture()).status, 503);
    } finally {
      process.env.FACE_API_URL = saved;
    }
    assert.deepEqual(storedFiles(), []);
  });

  test('the old 1:1 attendance mode is gone', async () => {
    const res = await submit('user1', (await capture()).body.token, 'attendance-check');
    assert.equal(res.status, 400);
    assert.match(res.body.message, /kiosk/);
  });
});

describe('liveness challenge', () => {
  const OTHER_FRAME = Buffer.alloc(90, 3).toString('base64');

  test('the server picks a random order of straight, left and right', async () => {
    const orders = new Set();
    for (let i = 0; i < 30; i += 1) {
      const { poses, expires_in: seconds, yaw_flip: flip } = await newChallenge();
      assert.equal(flip, false);
      assert.deepEqual([...poses].sort(), ['left', 'right', 'straight']);
      assert.equal(seconds, 60);
      orders.add(poses.join());
    }
    assert.ok(orders.size > 1, 'not always the same order');
  });

  test('FACE_LIVENESS=false asks for one straight frame', async () => {
    process.env.FACE_LIVENESS = 'false';
    try {
      assert.deepEqual((await newChallenge()).poses, ['straight']);
    } finally {
      delete process.env.FACE_LIVENESS;
    }
  });

  test('the face service gets the poses and the frames in order; only the straight one is kept', async () => {
    const { challenge_id, poses } = await newChallenge();
    const frames = poses.map((p) => (p === 'straight' ? PNG_DATA_URL : OTHER_FRAME));
    const res = await app.request('POST', '/api/auth/face/capture', { challenge_id, frames }, null, KIOSK);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(model.lastBody.poses, poses);
    assert.equal(model.lastBody.identify, false);
    assert.deepEqual(model.lastBody.frames, frames.map((f) => f.replace(/^data:image\/png;base64,/, '')));
    assert.equal((await submit('user1', res.body.token)).status, 200);
    const [stored] = storedFiles();
    assert.deepEqual(fs.readFileSync(path.join(storage.faceStorageDir(), stored)),
      Buffer.from(PNG_DATA_URL.split(',')[1], 'base64'));
  });

  test('a challenge is used once, and the frame count must match', async () => {
    const { challenge_id, poses } = await newChallenge();
    const frames = poses.map(() => PNG_DATA_URL);
    assert.equal((await app.request('POST', '/api/auth/face/capture', { challenge_id, frames }, null, KIOSK)).status, 200);
    const reused = await app.request('POST', '/api/auth/face/capture', { challenge_id, frames }, null, KIOSK);
    assert.deepEqual([reused.status, reused.body.code], [400, 'challenge_expired']);
    const unknown = await app.request('POST', '/api/auth/face/capture',
      { challenge_id: crypto.randomUUID(), frames }, null, KIOSK);
    assert.equal(unknown.status, 400);
    const short = await newChallenge();
    const res = await app.request('POST', '/api/auth/face/capture',
      { challenge_id: short.challenge_id, frames: [PNG_DATA_URL] }, null, KIOSK);
    assert.equal(res.status, 400);
    assert.match(res.body.message, /3 camera frame/);
  });

  test('a wrong pose or a changed face is refused with its message', async () => {
    for (const reason of ['wrong_pose', 'not_same_person']) {
      model.faceLiveness = () => ({ status: 422, body: { detail: { reason, message: `fake ${reason}`, step: 1 } } });
      const res = await capture();
      assert.deepEqual([res.status, res.body.message], [422, `fake ${reason}`]);
    }
    assert.deepEqual(tempFiles(), []);
  });
});

describe('face images: admin-only access, deletion and sweep', () => {
  test('only admins can fetch a face image, and it is not cached', async () => {
    await register('user1');
    const asAdmin = await fetch(`${app.base}/api/admin/users/user1/face`, { headers: { Cookie: adminCookie } });
    assert.equal(asAdmin.status, 200);
    assert.equal(asAdmin.headers.get('content-type'), 'image/png');
    assert.equal(asAdmin.headers.get('cache-control'), 'no-store');
    assert.ok((await asAdmin.arrayBuffer()).byteLength > 0);
    assert.equal((await app.request('GET', '/api/admin/users/user1/face', null, studentCookie)).status, 403);
    assert.equal((await app.request('GET', '/api/admin/users/user1/face')).status, 401);
    assert.equal((await app.request('GET', '/api/admin/users/s2/face', null, adminCookie)).status, 404);
  });

  test('deleteUserFaces removes the row and the file', async () => {
    await register('user1');
    assert.equal(await storage.deleteUserFaces('user1'), 1);
    assert.deepEqual(storedFiles(), []);
    assert.equal((await q('SELECT COUNT(*)::int n FROM user_faces'))[0].n, 0);
  });

  test('deleting the account in SQL leaves an orphan the startup sweep removes', async () => {
    await register('user1');
    await q("DELETE FROM users WHERE id = 'user1'");
    assert.equal((await q('SELECT COUNT(*)::int n FROM user_faces'))[0].n, 0, 'row cascades');
    assert.equal(storedFiles().length, 1, 'file still on disk');
    fs.writeFileSync(path.join(storage.faceStorageDir(), `${crypto.randomUUID()}.jpg`), 'stray');
    fs.writeFileSync(path.join(storage.faceStorageDir(), 'keep-me.txt'), 'not ours');
    assert.equal(await storage.pruneOrphanFaceFiles(), 2);
    assert.deepEqual(storedFiles(), []);
    assert.ok(listDir(storage.faceStorageDir()).includes('keep-me.txt'), 'only touches our own file names');
  });
});
