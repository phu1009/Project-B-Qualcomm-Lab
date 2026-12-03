# Project-A — lab equipment borrowing

Lab borrow system: an Expo app (students and teachers), a Node/Express backend, a
Python FastAPI face + scan service (reached only through Node), Postgres, and an
admin web app (`frontend/`) that also hosts the attendance kiosk and face
registration pages.

Requires: Node.js 22, PostgreSQL 18, Python 3, Expo Go on the phones.

## First-time setup

1. **Backend** — `cd backend`, `npm install`, copy `.env.example` to `.env` and fill in
   the database login, `SESSION_SECRET` and `KIOSK_KEY` (a long random string).
2. **Database** — `npm run migrate` (applies `database/migrations/*` in order).
3. **Python** — in the venv: `pip install deepface==0.0.99 rfdetr==1.12.1 fastapi uvicorn
   python-dotenv pillow numpy torch tensorflow tf-keras`. Model weights go in
   `backend/services/face/scan_weights/` (`kit_weights.pt`, `single_items_weights.pt`;
   not in git). The anti-spoofing weights download on the first start.
4. **Web** — `cd frontend`, `npm install`, copy `.env.example` to `.env` (leave
   `VITE_API_URL` empty).
5. **App** — `cd my-app`, `npm install`, copy `.env.example` to `.env`.

## Demo startup (every time)

Run each in its own terminal, in this order.

1. **Point everything at this PC's IP** (after any network change):
   `cd backend` → `npm run set-ip` (or `npm run set-ip -- 192.168.1.78`; `-- --dry-run` to preview).
2. **Demo data** — `npm run seed:demo` creates a class starting *now* (teacher1 with
   user1–user4) and links every item to it. `npm run seed:demo -- --starts-in 60`
   demos "class in one hour". user5 has no classes (shows the request flow).
3. **Python face + scan service** (stays on this PC; only Node calls it):
   `cd backend\services\face` →
   `C:\venvs\.venv\Scripts\python.exe -m uvicorn face_service:app --host 127.0.0.1 --port 8000`
   (wait for "index ready": it loads the models, anti-spoofing and face index first).
4. **Backend** — `cd backend` → `npm run dev` (http on 3000; the phone app uses this).
5. **Admin web + kiosk** — `cd frontend` → `npm run dev` → `https://<PC IP>:5173`
   (`/admin/...`, `/kiosk`, `/face/register`).
6. **App** — `cd my-app` → `npx expo start -c` (the `-c` clears Metro's cache; always
   use it after an IP change, or the old address stays baked in).

### Firewall (once, PowerShell as administrator)

```powershell
New-NetFirewallRule -DisplayName "Project-A demo" -Direction Inbound -Protocol TCP -LocalPort 3000,3443,5173,8081 -Action Allow -Profile Private
```

Port 8000 (Python) is deliberately not opened. Use a *Private* Wi-Fi profile.

### Kiosk tablet

- Open `https://<PC IP>:5173/kiosk` (attendance) or `/face/register`, accept the
  certificate warning once (local mkcert certificate), enter `KIOSK_KEY` once.
- Cameras need https; the dev server proxies `/api`, so the page never calls an http API.
- Registration never replaces an existing face: clear it in the admin web (**Faces**).

### One address for everything (optional, for a tunnel)

`cd frontend` → `npm run build:served`, then start the backend with `SERVE_WEB=true`:
the backend serves the admin web, kiosk and API on one origin. For tablet cameras over
the LAN set `SSL_KEY_PATH` / `SSL_CERT_PATH` (e.g. the mkcert files in
`%USERPROFILE%\.vite-plugin-mkcert\`) to add `https://<PC IP>:3443`. Behind a TLS
tunnel, forward to port 3000 and set `TRUST_PROXY=true`.

## Demo accounts

From the mock directory (`backend/services/mockDirectory.js`): students `user1`–`user5`,
teachers `teacher1`–`teacher3`. An account is created on its **first login with the
password typed then**. The admin account is the existing `admin` user.

## Tests

- Backend: `cd backend` → `npm test` (clones the dev DB schema into `project_a_test`).
- Python rules: `cd backend\services\face` → `C:\venvs\.venv\Scripts\python.exe -m unittest test_face_checks test_face_index`.
- App: `cd my-app` → `npx tsc --noEmit` and `npx expo lint`. Web: `cd frontend` → `npx eslint src`.

## Troubleshooting

- App says it cannot reach the API: run `npm run set-ip`, restart the backend, `npx expo start -c`.
- Kiosk page stuck on "Loading…" or camera blocked: open it with `https://`, not `http://`.
- "Face service is unavailable": start the Python service (step 3) and wait for "index ready".
- Per-frame scan logging: `SCAN_DEBUG=true` in `backend/.env` (optionally `SCAN_DEBUG_SAVE_DIR`).
