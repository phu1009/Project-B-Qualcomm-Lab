// Points the demo at this PC's current LAN address.
//
//   npm run set-ip                      detect the LAN IPv4 address
//   npm run set-ip -- 192.168.1.78      use this address
//   npm run set-ip -- --dry-run         show the changes without writing
//
// Updates only these keys and keeps everything else in the files:
//   my-app/.env    EXPO_PUBLIC_API_URL = http://<ip>:<PORT>
//   frontend/.env  VITE_API_URL = (empty: same-origin /api proxy), VITE_PROXY_TARGET = http://localhost:<PORT>
//   backend/.env   CORS_ORIGINS gains http://localhost:8081 and http://<ip>:8081 (Expo web); others kept
// Afterwards: restart the backend, and restart Metro with a cleared cache (npx expo start -c).
import fs   from 'fs';
import os   from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

// Private LAN addresses first (192.168.x, 10.x, 172.16-31.x); skips loopback,
// link-local and virtual adapters such as WSL / Hyper-V / VirtualBox.
export const pickLanIp = (interfaces) => {
  const candidates = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (/vethernet|wsl|hyper-v|virtualbox|vmware|docker|loopback/i.test(name)) continue;
    for (const a of addresses ?? []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      const [x, y] = a.address.split('.').map(Number);
      const rank = x === 192 && y === 168 ? 0 : x === 10 ? 1 : x === 172 && y >= 16 && y <= 31 ? 2 : 3;
      candidates.push({ address: a.address, rank, name });
    }
  }
  candidates.sort((l, r) => l.rank - r.rank);
  return candidates[0]?.address ?? null;
};

// Sets KEY=value lines (adding missing ones at the end); leaves all else intact.
export const updateEnvText = (text, updates) => {
  const lines = text.split(/\r?\n/);
  const seen = new Set();
  const out = lines.map((line) => {
    const match = /^\s*([A-Z0-9_]+)\s*=/.exec(line);
    if (!match || !(match[1] in updates)) return line;
    seen.add(match[1]);
    return `${match[1]}=${updates[match[1]]}`;
  });
  const missing = Object.keys(updates).filter((key) => !seen.has(key));
  if (out.length === 1 && out[0] === '') out.length = 0; // empty or new file
  if (missing.length) {
    if (out.length && out[out.length - 1] !== '') out.push('');
    for (const key of missing) out.push(`${key}=${updates[key]}`);
    out.push('');
  }
  return out.join(text.includes('\r\n') ? '\r\n' : '\n');
};

export const readEnvValue = (text, key) => {
  const match = new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm').exec(text);
  return match ? match[1].trim() : null;
};

export const withOrigin = (list, origin) => {
  const items = (list ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return items.includes(origin) ? items.join(',') : [...items, origin].join(',');
};

const main = () => {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const given = args.find((a) => IPV4.test(a));
  const ip = given ?? pickLanIp(os.networkInterfaces());
  if (!ip) throw new Error('No LAN IPv4 address found; pass one: npm run set-ip -- 192.168.1.78');

  const backendEnvPath = path.join(ROOT, 'backend', '.env');
  const backendEnv = fs.existsSync(backendEnvPath) ? fs.readFileSync(backendEnvPath, 'utf8') : '';
  const port = readEnvValue(backendEnv, 'PORT') || '3000';

  const plan = [
    [path.join(ROOT, 'my-app', '.env'), { EXPO_PUBLIC_API_URL: `http://${ip}:${port}` }],
    [path.join(ROOT, 'frontend', '.env'), { VITE_API_URL: '', VITE_PROXY_TARGET: `http://localhost:${port}` }],
    // Expo web from the phone's address and from this laptop (key w opens localhost).
    [backendEnvPath, {
      CORS_ORIGINS: withOrigin(
        withOrigin(readEnvValue(backendEnv, 'CORS_ORIGINS'), 'http://localhost:8081'),
        `http://${ip}:8081`,
      ),
    }],
  ];

  console.log(`LAN address: ${ip}${given ? ' (given)' : ' (detected)'}`);
  for (const [file, updates] of plan) {
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const after = updateEnvText(before, updates);
    const rel = path.relative(ROOT, file);
    if (before === after) { console.log(`  ${rel}: already up to date`); continue; }
    for (const [key, value] of Object.entries(updates)) console.log(`  ${rel}: ${key}=${value}`);
    if (!dryRun) fs.writeFileSync(file, after);
  }
  if (dryRun) { console.log('Dry run: nothing written.'); return; }
  console.log('\nNext:');
  console.log('  1. Restart the backend (npm run dev in backend/).');
  console.log('  2. Restart Metro with a cleared cache: npx expo start -c (in my-app/).');
  console.log(`  3. Phone app API: http://${ip}:${port}   Admin web / kiosk: https://${ip}:5173`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}
