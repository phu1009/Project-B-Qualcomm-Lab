# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Scanning: QR first for single items; kits have no QR (picked from list, returned by contents).
  Borrow and return both need a scan that passes (no "anyway"); every return frame is saved
  first (`return_photos`) and shown on Returns to check.
- People: admin Accounts page (`users.created_by`, kept by sync and reset:demo). The made-up
  directory (`mockDirectory.js`: user1-5, teacher1-3 and classes) is on only with
  MOCK_DIRECTORY=on (tests); old rows: `npm run clean:test-data`. Classes: admin Classes page,
  course name typed in. `npm run seed:demo [-- --starts-in N]` = class starting now for
  DEMO_TEACHER / DEMO_STUDENTS, everyone checked out. Basis: own class
  now, else approved window (`borrow_permissions`), else 403 `request_required`.
- Notifications in-app only (event ones in the event's transaction, minute job deduped).
- Requests: approvers per type (see requestService.js header); approval creates the window.
- Faces: one face ≥112 px; MiniFASNet on the straight frame (mn3 logged only, see docx); liveness challenge (straight/left/right, server's
  random order, nose-vs-eyes yaw, same person) via `/face/liveness`; MTCNN default
  (`FACE_DETECTOR=retinaface` ~4 s/frame here). UUID files in `FACE_STORAGE_DIR`.
- Kiosk (Phase 4): `KIOSK_KEY` entered once per tablet; no PIN, no login on the tablet.
  Registration (`/face/register`) for any directory student/teacher, never overwrites
  (admin clears via `DELETE /api/admin/users/:id/face`); creates the account with no
  password yet (first login sets it). Attendance (`/kiosk`): who first (app scans the
  kiosk's QR, new every 20 s and after each scan; or typed id), then face 1:1 against that
  account (< 0.5), 3 tries; window 10 min before → 20 min after start; row written at
  the kiosk. Admin alerts: 3 failed face checks in a row (once per streak), every spoof.
- Web dev server is https (mkcert) and proxies `/api`; leave `VITE_API_URL` empty.
- Demo: `npm run set-ip` after a network change; `SERVE_WEB=true` + `npm run build:served`
  serves web + API on one origin (http PORT for phones, https HTTPS_PORT if certs set).
  `npm run reset:demo -- --yes` backs up, clears activity + non-admin users (keeps items,
  units, QR links, labs, classes, admins, admin-made accounts); see `docs/DEMO_OVERVIEW.md`.

## Done
- loan-scan-flow, phase1-4 (git log); phase5-admin-demo (PR #4): admin web, same-origin serving,
  set-ip, reset:demo, README; Project-B UI port (phu1009/Project-B-Qualcomm-Lab dbeec05).
- feature/face-liveness: liveness, 1:1 kiosk check-in, admin Accounts page, QR page Add unit for
  new items; docs/anti-spoofing-decisions.docx sections 8-9: face scan walkthrough, demo script.

## Next
- Rehearse the demo script (docx section 9) with the phone and kiosk; one id per face.

## Open
- Not yet tried on a real phone + kiosk: scan-the-kiosk check-in, return photos. No delete-account endpoint.
