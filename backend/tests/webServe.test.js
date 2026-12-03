import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDatabase, seed, startFakeModel, startApp, PASSWORD } from './helpers/testEnv.js';

// Read when app.js loads, so this file (its own test process) sets them first.
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'project-a-web-'));
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>admin web</title>');
fs.mkdirSync(path.join(dist, 'assets'));
fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
process.env.SERVE_WEB = 'true';
process.env.WEB_DIST = dist;

let model;
let app;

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

const get = (url) => fetch(`${app.base}${url}`);

test('page routes get the web app shell; files are served as files', async () => {
  for (const route of ['/kiosk', '/admin/returns', '/face/register', '/']) {
    const res = await get(route);
    assert.equal(res.status, 200, route);
    assert.match(await res.text(), /admin web/, route);
  }
  const asset = await get('/assets/app.js');
  assert.equal(await asset.text(), 'console.log(1)');
});

test('same-origin requests carrying an Origin header are allowed (module scripts, POSTs)', async () => {
  const asset = await fetch(`${app.base}/assets/app.js`, { headers: { Origin: app.base } });
  assert.equal(asset.status, 200);
  const login = await fetch(`${app.base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: app.base },
    body: JSON.stringify({ id: 's1', password: 'wrong' }),
  });
  assert.equal(login.status, 401, 'reaches the route, not blocked by CORS');
  const foreign = await fetch(`${app.base}/assets/app.js`, { headers: { Origin: 'http://evil.example' } });
  assert.equal(foreign.status, 403, 'other origins are still refused');
});

test('/api is never answered with the web app', async () => {
  const res = await get('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.doesNotMatch(await res.text(), /admin web/);
  assert.equal((await get('/api/notifications')).status, 401, 'real API routes still answer');
});

test('login over plain http sets a cookie that works over http (not Secure)', async () => {
  const res = await fetch(`${app.base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 's1', password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.doesNotMatch(cookie, /Secure/);
});
