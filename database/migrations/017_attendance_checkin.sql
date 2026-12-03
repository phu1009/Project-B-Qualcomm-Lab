-- Class attendance through the kiosk: face → identified → QR (ATT:<token>) → the
-- person's own app redeems it. Check-ins stay in the existing `attendance` table.

-- session_date: the lab-local date of the class session; kiosk_at: when the face
-- was identified; checked_in_at (existing): when the QR was redeemed.
-- Rows written before this migration have no session_date and are left as they are
-- (they include duplicates from the old flow); the one-per-session rule applies to
-- every new check-in.
ALTER TABLE attendance ADD COLUMN session_date DATE;
ALTER TABLE attendance ADD COLUMN kiosk_at TIMESTAMPTZ;
CREATE UNIQUE INDEX attendance_session_key
  ON attendance (user_id, timetable_id, session_date) WHERE session_date IS NOT NULL;

-- One-time check-in codes. Only a SHA-256 of the random token is stored; the QR
-- never contains a user id. 60 seconds, single use.
CREATE TABLE attendance_tokens (
  id           BIGSERIAL PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id      VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timetable_id INTEGER NOT NULL REFERENCES timetable(id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  kiosk_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ
);
CREATE INDEX attendance_tokens_expiry_idx ON attendance_tokens (expires_at) WHERE used_at IS NULL;

-- What the kiosk saw, to spot repeated failures and spoof attempts.
CREATE TABLE kiosk_events (
  id         BIGSERIAL PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('identified', 'no_match', 'ambiguous', 'spoof')),
  user_id    VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX kiosk_events_created_idx ON kiosk_events (created_at DESC);
