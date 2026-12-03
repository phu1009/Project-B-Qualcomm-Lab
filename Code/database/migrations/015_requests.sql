-- Requests to use the lab or borrow outside class, their approval steps, and the
-- PDF attached to personal borrow requests. A fully approved request creates a
-- borrow_permissions window (Phase 2), which makeReservation already honours.

-- Uploaded first (POST /api/requests/attachments), attached when the request is made.
CREATE TABLE request_attachments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id   VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id    INTEGER,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE requests (
  id                SERIAL PRIMARY KEY,
  requester_id      VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_role    TEXT NOT NULL CHECK (requester_role IN ('student', 'teacher')),
  kind              TEXT NOT NULL CHECK (kind IN ('lab_usage', 'borrow')),
  -- borrow only: personal | coursework | extracurricular (students), teacher (teachers)
  borrow_type       TEXT CHECK (borrow_type IN ('personal', 'coursework', 'extracurricular', 'teacher')),
  item_id           INTEGER REFERENCES items(id) ON DELETE CASCADE,
  lab_id            INTEGER REFERENCES labs(id) ON DELETE CASCADE,
  timetable_id      INTEGER REFERENCES timetable(id) ON DELETE SET NULL,  -- coursework class
  chosen_teacher_id VARCHAR(255),  -- lab usage approver, or extracurricular FYI
  starts_at         TIMESTAMPTZ NOT NULL,
  ends_at           TIMESTAMPTZ NOT NULL,
  note              TEXT,
  video_url         TEXT,          -- personal: YouTube demo link, never fetched
  attachment_id     UUID REFERENCES request_attachments(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'denied', 'cancelled')),
  permission_id     INTEGER REFERENCES borrow_permissions(id) ON DELETE SET NULL,
  decided_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT requests_window_check CHECK (ends_at > starts_at),
  CONSTRAINT requests_scope_check CHECK (
    (kind = 'lab_usage' AND lab_id IS NOT NULL AND item_id IS NULL AND borrow_type IS NULL)
    OR (kind = 'borrow' AND item_id IS NOT NULL AND lab_id IS NULL AND borrow_type IS NOT NULL)
  ),
  CONSTRAINT requests_role_type_check CHECK (
    borrow_type IS NULL OR (borrow_type = 'teacher') = (requester_role = 'teacher')
  ),
  CONSTRAINT requests_decided_check CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX requests_requester_idx ON requests (requester_id, created_at DESC);

ALTER TABLE request_attachments ADD CONSTRAINT request_attachments_request_fkey
  FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE SET NULL;

-- One row per approval the request needs. A teacher step names that teacher; the
-- admin step can be decided by any admin.
CREATE TABLE request_approvals (
  id            SERIAL PRIMARY KEY,
  request_id    INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  approver_role TEXT NOT NULL CHECK (approver_role IN ('teacher', 'admin')),
  approver_id   VARCHAR(255),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  reason        TEXT,
  decided_by    VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TIMESTAMPTZ,
  CONSTRAINT request_approvals_step_key UNIQUE (request_id, approver_role),
  CONSTRAINT request_approvals_teacher_check CHECK ((approver_role = 'teacher') = (approver_id IS NOT NULL)),
  CONSTRAINT request_approvals_reason_check CHECK (status <> 'denied' OR length(btrim(coalesce(reason, ''))) > 0),
  CONSTRAINT request_approvals_decided_check CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE INDEX request_approvals_pending_idx ON request_approvals (approver_role, approver_id)
  WHERE status = 'pending';
