# Swinburne Vietnam · Qualcomm Lab Management

Capstone Project B (COS40006): a borrow–return system for the Qualcomm Lab's equipment
(Arduino boards and a 36-slot sensor kit) at Swinburne Vietnam.

- **Student app** (Expo / React Native, runs in Expo Go): see the timetable, borrow a board by
  scanning its QR sticker (a kit is picked from a list), return it with an AI check of the board
  or kit, track borrowing history, send requests, and check in to class by scanning the kiosk's code.
- **Admin web** (React + Vite): dashboard, classes, student and teacher accounts, inventory,
  reservations, returns, requests, QR sticker registration with the webcam, faces,
  notifications, checklist and feedback. *Returns* shows the photo taken at borrow next to the one
  taken at return. It also hosts the attendance **kiosk** (face check with a random head-turn
  challenge and anti-spoofing) and the **face registration** page.
- **Backend** (Node.js / Express + PostgreSQL), with a **Python FastAPI service** for face
  recognition and RF-DETR detection of boards and sensor-kit slots.

![Admin dashboard](docs/screenshots/dashboard.png)

## Screenshots

| Login | Accounts (new account, sessions picked by day and time) |
|---|---|
| ![Login](docs/screenshots/login.png) | ![Accounts](docs/screenshots/accounts.png) |

| Inventory (real boards) | QR stickers |
|---|---|
| ![Inventory](docs/screenshots/inventory.png) | ![QR stickers](docs/screenshots/qr-stickers.png) |

## Repository layout

```
Code/                 source code
  backend/            Express API, migrations runner, demo seed, Python face + scan service
  frontend/           admin web, kiosk and face registration (https://<PC IP>:5173)
  my-app/             student / teacher app (Expo)
  database/           base dump and SQL migrations 001–018
project-b-scripts/    Windows scripts: setup-demo.ps1 (once), start-demo.ps1 (every demo)
weights/              RF-DETR model weights (Git LFS): kit_weights.pt, single_items_weights.pt
docs/screenshots/     images used in this README
```

```mermaid
flowchart LR
  App[Expo app<br/>phone] -->|http :3000| API[Node / Express]
  Web[Admin web + kiosk<br/>https :5173] -->|/api| API
  API --> DB[(PostgreSQL)]
  API -->|localhost :8000| AI[Python FastAPI<br/>face + RF-DETR scan]
```

## Requirements

On the Windows PC that runs the demo:

- [Git](https://git-scm.com/) and [Git LFS](https://git-lfs.com/) (the weights are stored with LFS)
- [Node.js 22](https://nodejs.org/) or newer
- [Python 3.11–3.13](https://www.python.org/)
- [PostgreSQL](https://www.postgresql.org/download/windows/) (18 restores `database/project_a.dump`
  directly; older versions use `project-b-scripts/project_b_any_pg.sql` automatically)

On each phone: **Expo Go**, connected to the **same Wi-Fi** as the PC.

## Quick start (Windows)

### 1. Get the code

```powershell
git lfs install
git clone https://github.com/phu1009/Project-B-Qualcomm-Lab.git
cd Project-B-Qualcomm-Lab
```

If the two `.pt` files in `weights\` are only a few hundred bytes, LFS was not installed
when you cloned: run `git lfs pull`.

### 2. Set up once

```powershell
cd project-b-scripts
powershell -ExecutionPolicy Bypass -File .\setup-demo.ps1
```

The script asks for your PostgreSQL `postgres` password once, then:

1. checks Git, Node.js, Python and PostgreSQL;
2. creates the `.env` files (database login, session secret, kiosk key);
3. creates the `project_a` database, loads the base data and runs every migration;
4. installs the npm packages of `backend`, `frontend` and `my-app`;
5. creates the Python venv `C:\venvs\project-b` (torch, tensorflow, deepface, rfdetr: the first
   time takes 5–15 minutes) and copies the weights into `Code\backend\services\face\scan_weights`;
6. points the app and web at this PC's LAN IP and seeds the demo data.

It is safe to run again: finished steps are skipped. The kiosk key it prints is in
`Code\backend\.env` (`KIOSK_KEY`).

Allow the phones to reach the PC (PowerShell **Run as administrator**, once):

```powershell
New-NetFirewallRule -DisplayName "Project-B demo" -Direction Inbound -Protocol TCP -LocalPort 3000,3443,5173,8081 -Action Allow -Profile Private
```

### 3. Start the demo (every time)

```powershell
cd project-b-scripts
powershell -ExecutionPolicy Bypass -File .\start-demo.ps1
```

It updates the IP, applies new database migrations, creates a demo class that starts now (for the accounts set in
`DEMO_TEACHER`, `DEMO_COURSE` and `DEMO_STUDENTS` in `Code/backend/.env`; skipped if they are empty), and opens
four windows in order: **Python service :8000**, **backend :3000**, **admin web :5173** and
**Expo**. Options: `-StartsIn 60` makes the demo class start in 60 minutes; `-NoSeed` keeps the
existing data.

| What | Where |
|---|---|
| Admin web | `https://localhost:5173/admin` (other devices: `https://<PC IP>:5173/admin`) |
| Attendance kiosk | `https://<PC IP>:5173/kiosk` |
| Face registration | `https://<PC IP>:5173/face/register` |
| Student app | scan the QR code in the Expo window with Expo Go |

The first time Vite starts it asks to install a local HTTPS certificate (mkcert): accept it,
because the kiosk and face pages need HTTPS for the camera.

### Accounts

| Role | Accounts | Password |
|---|---|---|
| Admin | `admin` | `admin` |
| Students and teachers | the accounts created on the admin web's *Accounts* page | set there |

The old test accounts (`user1`–`user5`, `teacher1`–`teacher3`), the test courses `cos1`/`cos2` and
their classes are no longer created. To remove the ones already in the database, close the four demo
windows, then:

```powershell
cd Code\backend
npm run clean:test-data            # shows what would be removed, changes nothing
npm run clean:test-data -- --yes   # backs up to Code\database\backups, then removes it
```

Accounts made on the *Accounts* page and their classes are kept.

**Classes:** admin web → *Classes* → *+ Add Class*: type the course's real name (or pick one already
used; a new name creates the course), pick the teacher, the day and the times.

**New students or teachers:** admin web → *Accounts* → *New account*: the ID, the role and a password
(or leave it empty: the first login sets it). For a student, tick the class sessions: each shows its
day, time, teacher and class id, so the right session of a course is picked, and a session at the same
time as one already ticked is greyed out. They log in to the app straight away. Later, *Classes* on a
student's row adds or removes sessions, and *Reset password* gives a new password. A new teacher has
every teacher function: pick them as the teacher of a class on the *Classes* page; students can choose
them as approver or supervising teacher in requests.

### Demo flow

0. **Accounts** — admin web → *Accounts*: create a student (e.g. `SWH00123`) and log in with it on the app.
1. **Register stickers** — admin web → *QR stickers* → *Scan*, hold each board's sticker to the webcam.
2. **Borrow** — log in to the app as a student who is in a class now and scan a board's QR sticker; the borrow is recorded.
3. **Return** — app → *History* → *Return*: the camera checks the board (or the 36 kit slots) with
   RF-DETR. A return needs a scan that passes, like a borrow.
4. **Check in** — register a face on `/face/register` (type the ID, glasses off, follow the arrows).
   Open `/kiosk`: it shows a QR code that changes every few seconds. In the app, *Check in to class* →
   *Scan kiosk code* → scan it; then look at the kiosk and follow the arrows (straight, left, right in
   a random order). MiniFASNet checks the face is real, and it must match the account 1:1.
5. **Admin** — follow everything on the dashboard, reservations and notifications; on *Returns*, click
   a photo to see the borrow and return photos side by side, then mark the return *Fine* or *Issue*.

## Troubleshooting

| Problem | Fix |
|---|---|
| App says it cannot reach the server | PC and phone on the same Wi-Fi; firewall rule above; rerun `start-demo.ps1` after any network change (it rewrites the IP and clears Metro's cache). |
| Kiosk: "No class check-in is open for you" | The student has no class right now. Rerun `start-demo.ps1` to create a fresh demo class. |
| Face registration: "already registered" | Use another student, or delete the face in admin web → *Faces*. |
| Kiosk refuses a real face ("We couldn't see that turn", or a spoof verdict) | Face the camera in good light, glasses off, turn clearly and hold until it takes the frame, then try again. Only to rescue a demo: `FACE_ANTI_SPOOFING=false` in `Code\backend\.env`, then rerun `start-demo.ps1`. |
| Python window warns that `anti-spoof-mn3` is missing | Optional second model, logged only; MiniFASNet (downloaded on the first start, needs Internet) decides. To add it, see `Code/README.md`. |
| `ERR_CERT` / camera blocked on a tablet | Open `https://<PC IP>:5173` and accept the certificate, or install the mkcert root CA on the tablet. |
| Python window: a DLL "blocked by Application Control policy" | A Windows policy (Smart App Control or a managed-device policy) is blocking a Python package. Run the demo on a PC without that policy. |
| `weights\*.pt` are tiny text files | `git lfs pull` |

Running each part by hand, the environment variables and the test commands are described in
[`Code/README.md`](Code/README.md).

## Credits

Built by the Project B team (COS40006, Swinburne University of Technology, Vietnam) on top of the
team's Project A code base. The Swinburne logo belongs to Swinburne University of Technology.
