# Demo overview — every flow, its input and output, and what the demo needs

Who uses what: **students / teachers** use the Expo app (`my-app/`). The **admin**
uses the admin web (`frontend/`, `/admin/...`). The **kiosk tablet** opens `/kiosk` and
`/face/register` on the same web app. Node (`backend/`) is the only thing that talks to
Postgres and to the Python service (faces + item scanning, port 8000, never exposed).

---

## 1. Sign in (all roles)

| | |
|---|---|
| Where | App login screen; admin web `/login` |
| Input | `POST /api/auth/login` `{ id, password }` |
| Rules | Accounts the admin created on the **Accounts** page (and, with `MOCK_DIRECTORY=on`, the made-up test ids `user1`–`user5`, `teacher1`–`teacher3`, created on their **first** login with the password typed then). 10 tries / 15 min. |
| Output | Session cookie + `{ user: { id, role, ... } }`. `GET /api/auth/me` re-reads it. |
| Stored | `users` (on first login) |

## 2. Class sync and borrow basis (background)

- Classes are made on the admin **Classes** page (real course name typed in, teacher picked).
  With `MOCK_DIRECTORY=on`, `classSync` also copies the made-up test classes at startup.
  `npm run seed:demo` links every item to every course and, with `DEMO_TEACHER`,
  `DEMO_COURSE` and `DEMO_STUDENTS` set in `backend/.env`, adds a class starting **now** for
  them and checks everyone out of it (run it again to demo check-in again).
- A borrow is allowed only with a **basis**: either a class period the user is in right now
  (the loan is due when the class ends), or an approved `borrow_permissions` window
  (flow 5; due at the end of the window). With no basis the API answers 403
  `code: request_required` and the app shows **Request permission**.

## 3. Borrow (app → Scan)

Two separate modes on the scan screen.

**Single item mode**
1. Scan the item's QR (`https://q.me-qr.com/<8 chars>`) → `POST /api/units/resolve { qr_text }`
   → `{ unit id, item_id, name, kind }`.
2. The camera sends frames → `POST /api/reservations/scan-frame/single { image_b64, ... }`.
   Python (RF-DETR, single-item weights) detects the item. Output: pass/fail, the
   detected item and a `single_scan_id`.
3. `POST /api/reservations { qr_text, single_scan_id }` → **201** `Item borrowed successfully`
   with the reservation (`due_at`).

**Kit mode**
1. `GET /api/reservations/kits` → the kits that can be borrowed. Kits have **no QR sticker**:
   the student picks the unit from this list (a QR code on a kit is refused).
2. Frames → `POST /api/reservations/scan-frame/kit`. Python counts the boxes per class
   (`empty`, `2xsensor`). A kit can be borrowed only when the counts add up to the
   kit's `slot_count`. Up to `KIT_MAX_WEAK_BOXES` (2) low-confidence boxes are allowed.
   Output: counts + `kit_scan_id`.
3. `POST /api/reservations { kit_unit_id, kit_scan_id }` → 201.

Stored: `scan_results` (the checkout scan), `reservations` (status `borrowed`, `due_at`,
`permission_id`), notification `borrowed`.

## 4. Return (app → My items → Return)

| | |
|---|---|
| Input | The same scan as borrowing (single items: QR first; kits: no QR, the loan says which kit), then `PATCH /api/reservations/:id/return { qr_text?, kit_scan_id / single_scan_id }` |
| Kit rule | Compared with the checkout scan, class by class: `empty` ≤ checkout and `2xsensor` ≥ checkout, total = `slot_count` |
| Single rule | The detected item must be the borrowed item |
| Photo | Every return frame is saved before the item model runs (`return_photos`, `RETURN_PHOTO_DIR`): official scans keep their frame (newest 3), previews keep the last one. Shown on Returns to check |
| Output | Only a scan that **passes** is saved, and a return needs one: no scan → 400, a failed scan → scan again. There is no "return anyway". (`return_flag` stays only on returns made before this rule.) |
| Stored | Reservation goes to pending verification; notification `returned` |

**Admin check** (`/admin/returns`, Returns to check): `GET /api/admin/pending-returns` → approve
(`PATCH /api/admin/reservations/:id/verify`) or report an issue (`.../report`). Each row shows the
return photo(s) (`GET /api/admin/return-photos/:id`, click to enlarge). On approve,
people watching the item are notified (flow 6). The borrower gets `return_resolved`.

## 5. Requests and approvals (app → Requests → New)

`GET /api/requests/options` gives labs, items and the user's classes. A request has
`starts_at` / `ends_at` (native date pickers, ≤ 14 days long, ≤ 60 days ahead) and an
optional note.

| Requester | Type | Extra input | Must approve | Also told |
|---|---|---|---|---|
| Student | `lab_usage` | `lab_id` (no teacher involved) | admin | |
| Student | borrow `personal` | `item_id`, https **YouTube** link, **PDF** literature review (`POST /api/requests/attachments`, max `REQUEST_PDF_MAX_MB`, 5–10) | admin | |
| Student | borrow `coursework` | `item_id`, `timetable_id` (one of their classes) | that class's teacher, then admin | |
| Student | borrow `extracurricular` | `item_id`, `chosen_teacher_id` (supervisor) | admin | the teacher |
| Teacher | `lab_usage` / borrow | `lab_id` or `item_id` | admin | |

- Approvers: teachers in the app (**To approve**: `GET /api/requests/to-approve`), the admin in
  `/admin/requests`. `PATCH /api/requests/:id/decision { decision, reason }`; a denial needs a
  reason and ends the request. The requester can cancel (`PATCH /:id/cancel`).
- Output when every step approves: a `borrow_permissions` row (item or lab, start–end), and the
  requester is notified. Borrowing inside that window then works (flow 3): **Scan now** on the
  approved request opens the scanner directly (on the Kit tab for a kit; `item_is_kit` in the list).
- A chosen teacher must have logged in at least once, or they cannot approve.

## 6. Catalog and watch (app → Catalog)

`GET /api/items/catalog` → items with how many units are free. On an item with none free,
**Watch** (`POST /api/items/:id/watch`, undo with `DELETE`). When a unit comes back and the
admin approves the return, every watcher gets a notification.

## 7. Notifications (app tab + admin web badge)

- `GET /api/notifications`, `GET /unread-count`, `PATCH /:id/read`, `PATCH /read-all`.
- Event notifications are written together with the event: borrowed, returned, return resolved,
  request steps and results, item available again, kiosk alerts for the admin (spoof attempt,
  repeated failed identifications).
- A job every minute sends the time-based ones: **due soon**, **overdue**, **class soon**.
  Each is sent once per user and loan / class.

## 8. Face registration (kiosk tablet → `/face/register`)

1. Enter the kiosk key once (`X-Kiosk-Key` header, checked against `KIOSK_KEY`).
2. Type the borrower id → `POST /api/auth/face/check-student { id, mode }` (any directory
   borrower, student or teacher; admins refused).
3. Liveness challenge: `POST /api/kiosk/challenge` gives straight / left / right in a random
   order; the page prompts each one and takes a frame → `POST /api/auth/face/capture
   { challenge_id, frames }` → a `faceToken`. Python checks every frame: one face, at least
   112 px, anti-spoofing, the head pointing the way asked (nose vs eyes), and the same person
   in all frames. Only the straight frame is kept.
4. `POST /api/auth/face/verify { user_id, faceToken, mode }` → the face is saved in
   `user_faces` + `backend/storage/faces/` and added to the face index.

Registration never replaces an existing face. The admin clears it in `/admin/faces`
(`DELETE /api/admin/users/:id/face`), then the person registers again.

## 9. Attendance (app → kiosk `/kiosk`)

1. **Kiosk code.** The kiosk screen polls `POST /api/kiosk/display` (kiosk key) every second and
   shows its code `KIOSK:<random>` as a QR. The code changes every 20 s (`KIOSK_CODE_SECONDS`) and
   as soon as it is scanned; one that just changed still works for 5 s.
2. **Who.** In the app, **Check in → Scan kiosk code** → `POST /api/attendance/scan { code }`. The
   login says who it is. Refused with `expired` (code changed), `busy` (someone is at that kiosk),
   `no_class` or `no_face`; `already` if checked in. Otherwise the backend holds a claim (2 min)
   and the kiosk's next poll returns it: `{ claim_id, user_id, course_name, challenge }`. Without a
   phone the person types their id: `POST /api/kiosk/claim { user_id }` gives the same claim.
   Check-in is open 10 min before to 20 min after the class start. The kiosk's **Not me / Cancel**
   is `POST /api/kiosk/cancel`.
3. **Face, 1:1.** The kiosk runs the liveness challenge (glasses off) → `POST /api/kiosk/verify
   { claim_id, challenge_id, frames }`. Python compares the straight frame with **that account's**
   registered face only (cosine distance under 0.5). Results:
   - `ok`: the `attendance` row is written there and then, the person gets a notification, and
     the app (polling `GET /api/attendance/current`) turns green.
   - `no_match` or `rejected` (no face, spoof, wrong pose, face changed): try again, 3 tries per
     claim; spoofs and 3 failures in a row alert the admin.

Stored: `attendance` (one row per user, class, date), `kiosk_events`. Kiosk codes and claims are
in memory only. (`attendance_tokens` held the earlier phone-shown codes and is no longer written.)

## 10. Admin web (`/admin/...`)

| Page | What it does |
|---|---|
| Dashboard | Counts, including returns to check |
| Classes | Create / edit classes, pick the teacher |
| Inventory | Items and units |
| QR stickers | Units without a QR (`?missing_qr=true`); set a unit's QR link (`PUT /api/admin/item-units/:id/qr-token`); **Delete** clears it (`{ qr: null }`); a **Change** left without a new sticker (Cancel, closing the scan window, a reload) keeps the old one and says so |
| Reservations | All loans, overdue shown (`is_overdue`) |
| Returns to check | Flow 4 |
| Requests | Flow 5, admin step |
| Accounts | Directory people and admin-made accounts; create a student (with classes) or teacher, password optional (else set at first login); reset a password; delete an account with everything that is theirs (refused while they have an item out; a teacher's classes are left with no teacher, requests waiting on them are cancelled) |
| Faces | Who has a face; view or clear it |
| Notifications | The admin's own notifications |
| Checklist, Feedback | Unchanged from before |

---

## What the demo needs

**Hardware and network**
- This PC runs everything. Phones (Expo Go) and the tablet must be on the **same Wi-Fi**,
  set to a *Private* network profile.
- Firewall ports open once: 3000, 3443, 5173, 8081 (README has the command). Port 8000 stays closed.
- At least two phones help: one student, one teacher. Plus a tablet (or laptop) with a camera
  for the kiosk.
- Physical items with QR stickers registered (`/admin/qr-tokens`), and a kit that matches
  the trained classes.

**Files that are not in git**
- `backend/.env`, `frontend/.env`, `my-app/.env` (copy each `.env.example`). In `backend/.env`,
  set a real `SESSION_SECRET` and `KIOSK_KEY`.
- Model weights `backend/services/face/scan_weights/kit_weights.pt` and `single_items_weights.pt`.
- Python venv outside OneDrive (`C:\venvs\.venv`).

**Startup order** (each in its own terminal; full commands in `README.md`)
1. `cd backend` → `npm run set-ip`
2. `npm run migrate`; optionally `npm run reset:demo -- --yes` for a clean slate; then `npm run seed:demo` (or `-- --starts-in 60` for "class in an hour")
3. Python: `uvicorn face_service:app --host 127.0.0.1 --port 8000`. Wait for **index ready**.
4. `npm run dev` in `backend/`
5. `npm run dev` in `frontend/` → `https://<PC IP>:5173`. Accept the certificate on the tablet once.
6. `npx expo start -c` in `my-app/`

**Accounts to prepare before the audience arrives**
- Create the teacher and student accounts on the admin **Accounts** page; put the students
  who borrow in class into today's class (one student with no class shows the request flow).
- The `admin` account for the web.
- Register the faces of the students who will check in (`/face/register`).

**Suggested demo order**
1. user1 borrows a single item during class (flow 3), then a kit.
2. user1 returns the kit: with one part missing the scan does not pass; with every part it does.
   Admin sees the return photo and approves it in Returns to check (flow 4).
3. user5 tries to borrow → **Request permission** → coursework / personal request. teacher1 approves in
   the app, admin approves in the web → user5 borrows (flow 5).
4. user2 watches an item that is out → it comes back → notification (flows 6–7).
5. Attendance: face at the kiosk → QR → Check in on the phone (flow 9). Show a photo of a face
   being refused as a spoof.

**If something goes wrong:** see Troubleshooting in `README.md`. Turn on
`SCAN_DEBUG=true` to log every frame.

**Not tested yet:** real faces on the tablet, phone cameras with the final weights, and the admin
pages while logged in. Do one full rehearsal on the demo Wi-Fi first.
