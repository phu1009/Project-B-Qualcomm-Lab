import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickLanIp, updateEnvText, readEnvValue, withOrigin } from '../scripts/setDemoIp.js';

test('pickLanIp prefers a real private LAN address over virtual adapters and link-local', () => {
  const ip = pickLanIp({
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.48.1', internal: false }],
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'Ethernet 2': [{ family: 'IPv4', address: '169.254.10.2', internal: false }],
    'Wi-Fi': [
      { family: 'IPv6', address: 'fe80::1', internal: false },
      { family: 'IPv4', address: '192.168.1.78', internal: false },
    ],
    Corp: [{ family: 'IPv4', address: '10.1.2.128', internal: false }],
  });
  assert.equal(ip, '192.168.1.78');
  assert.equal(pickLanIp({ lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }), null);
});

test('updateEnvText changes only the given keys and keeps comments, order and line endings', () => {
  const before = '# API\r\nEXPO_PUBLIC_API_URL=http://10.1.2.128:3000\r\nOTHER=keep\r\n';
  const after = updateEnvText(before, { EXPO_PUBLIC_API_URL: 'http://192.168.1.78:3000' });
  assert.equal(after, '# API\r\nEXPO_PUBLIC_API_URL=http://192.168.1.78:3000\r\nOTHER=keep\r\n');
});

test('updateEnvText appends missing keys and can set an empty value', () => {
  const after = updateEnvText('VITE_API_URL=http://10.0.5.38:3000\n', { VITE_API_URL: '', VITE_PROXY_TARGET: 'http://localhost:3000' });
  assert.equal(readEnvValue(after, 'VITE_API_URL'), '');
  assert.equal(readEnvValue(after, 'VITE_PROXY_TARGET'), 'http://localhost:3000');
  assert.equal(updateEnvText('', { A: '1' }), 'A=1\n', 'a new file has no stray blank first line');
  assert.equal(updateEnvText('B=2\n', { A: '1' }), 'B=2\n\nA=1\n');
});

test('withOrigin adds the Expo web origin once and keeps the others', () => {
  const list = 'http://localhost:5173,http://localhost:8081';
  assert.equal(withOrigin(list, 'http://192.168.1.78:8081'), `${list},http://192.168.1.78:8081`);
  assert.equal(withOrigin(`${list},http://192.168.1.78:8081`, 'http://192.168.1.78:8081'), `${list},http://192.168.1.78:8081`);
  assert.equal(withOrigin(null, 'http://x:8081'), 'http://x:8081');
});
