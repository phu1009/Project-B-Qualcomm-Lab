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
   not in git). The anti-spoofing weights download on the first start. Second anti-spoofing
   model (MIT licence, 12.3 MB), also not in git: download
   `https://storage.openvinotoolkit.org/repositories/open_model_zoo/public/2022.1/anti-spoof-mn3/anti-spoof-mn3.onnx`
   to `backend/services/face/face_weights/anti-spoof-mn3.onnx` (without it only MiniFASNet runs,
   and the service logs a warning).
4. **Web** — `cd frontend`, `npm install`, copy `.env.example` to `.env` (leave
   `VITE_API_URL` empty).
5. **App** — `cd my-app`, `npm install`, copy `.env.example` to `.env`.

## Demo startup (every time)

Run each in its own terminal, in this order.

1. **Point everything at this PC's IP** (after any network change):
   `cd backend` → `npm run set-ip` (or `npm run set-ip -- 192.168.1.78`; `-- --dry-run` to preview).
2. **Fresh start (optional, before a rehearsal)** — with the backend and Python service
   stopped: `npm run reset:demo -- --yes`. It backs up to `database/backups/`, then clears
   loans, requests, attendance, notifications, faces and every non-admin user (they sign up
   again on their next login). Items, units, QR links, labs, classes, admins and accounts
   created on the admin **Accounts** page are kept.
3. **Demo data** — `npm run seed:demo` adds the real lab devices, links every item to every
   course, and, when `DEMO_TEACHER`, `DEMO_COURSE` and `DEMO_STUDENTS` are set in
   `backend/.env`, creates a class for those accounts starting *now* and checks everyone out
   of it, so check-in can be shown again. `npm run seed:demo -- --starts-in 60` demos
   "class in one hour". Without them, create the class on the admin **Classes** page.
4. **Python face + scan service** (stays on this PC; only Node calls it):
   `cd backend\services\face` →
   `C:\venvs\.venv\Scripts\python.exe -m uvicorn face_service:app --host 127.0.0.1 --port 8000`
   (wait for "index ready": it loads the models, anti-spoofing and face index first).
5. **Backend** — `cd backend` → `npm run dev` (http on 3000; the phone app uses this).
6. **Admin web + kiosk** — `cd frontend` → `npm run dev` → `https://<PC IP>:5173`
   (`/admin/...`, `/kiosk`, `/face/register`).
7. **App** — `cd my-app` → `npx expo start -c` (the `-c` clears Metro's cache; always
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

## Accounts

Students and teachers are the accounts the admin creates on the admin **Accounts** page
(id and first password); they can log in straight away. The admin account is the existing
`admin` user. Classes are created on the **Classes** page: type the real course name (a new
name creates the course) and pick the teacher.

The made-up directory people (`user1`–`user5`, `teacher1`–`teacher3`) and their classes are
test fixtures, used only when `MOCK_DIRECTORY=on` (the automated tests set it). To remove the
old test rows (those accounts with their loans, requests and faces, the classes of `cos1`,
`cos2` and of the made-up teachers, and unused courses), stop the backend and the Python
service, then in `backend`: `npm run clean:test-data` (shows what would go), then
`npm run clean:test-data -- --yes` (backs up to `database/backups/` first).

The app can remember the id and password ("Remember password") in the phone's secure storage
and unlock them with fingerprint / Face ID.

## Tests

- Backend: `cd backend` → `npm test` (clones the dev DB schema into `project_a_test`).
- Python rules: `cd backend\services\face` → `C:\venvs\.venv\Scripts\python.exe -m unittest test_face_checks test_face_index test_scan_boxes`.
- App: `cd my-app` → `npx tsc --noEmit` and `npx expo lint`. Web: `cd frontend` → `npx eslint src`.

## Troubleshooting

- App says it cannot reach the API: run `npm run set-ip`, restart the backend, `npx expo start -c`.
- Kiosk page stuck on "Loading…" or camera blocked: open it with `https://`, not `http://`.
- "Face service is unavailable": start the Python service (step 4) and wait for "index ready".
- Face check tuning: the Python log prints `[face] liveness ... yaws=` per check; adjust
  `FACE_YAW_TURN_MIN` / `FACE_YAW_STRAIGHT_MAX`, or `FACE_YAW_FLIP=true` if left/right are swapped.
- Metro crashes with `EINVAL: invalid argument, readlink '...node_modules...'`: OneDrive made some
  installed files online-only. In PowerShell, in `my-app`: `attrib +P -U node_modules /S /D`
  (always keep on this device), delete the folders named in the error, run `npm install`, then
  `git checkout -- package-lock.json`.
- Per-frame scan logging: `SCAN_DEBUG=true` in `backend/.env` (optionally `SCAN_DEBUG_SAVE_DIR`).
