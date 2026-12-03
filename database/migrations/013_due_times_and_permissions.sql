-- Loans get a due time; borrowing outside class needs a permission window.

-- An approved request grants one user a time window to borrow one item type or
-- anything in one lab. Phase 3's approval flow creates these rows.
CREATE TABLE borrow_permissions (
  id         SERIAL PRIMARY KEY,
  user_id    VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  item_id    INTEGER REFERENCES items(id) ON DELETE CASCADE,
  lab_id     INTEGER REFERENCES labs(id) ON DELETE CASCADE,
  reason     TEXT,
  created_by VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT borrow_permissions_window_check CHECK (ends_at > starts_at),
  CONSTRAINT borrow_permissions_scope_check CHECK (num_nonnulls(item_id, lab_id) = 1)
);
CREATE INDEX borrow_permissions_user_idx ON borrow_permissions (user_id, ends_at);

ALTER TABLE reservations ADD COLUMN due_at TIMESTAMPTZ;
ALTER TABLE reservations ADD COLUMN permission_id INTEGER
  REFERENCES borrow_permissions(id) ON DELETE SET NULL;

-- Existing loans are due at the end of their class slot on the day they were
-- borrowed. borrow_date is a local timestamp written in the DB's own time zone.
UPDATE reservations r
   SET due_at = ((r.borrow_date::date + t.end_time) AT TIME ZONE current_setting('TimeZone'))
  FROM timetable t
 WHERE t.id = r.timetable_id AND r.due_at IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM reservations WHERE due_at IS NULL) THEN
    RAISE EXCEPTION 'some loans have no class slot to derive a due time from; fix them before applying 013';
  END IF;
END $$;
ALTER TABLE reservations ALTER COLUMN due_at SET NOT NULL;

CREATE INDEX reservations_open_due_idx ON reservations (due_at) WHERE actual_return_date IS NULL;

-- Loans under a permission window have no class slot, so timetable/course are
-- LEFT JOINs now; the view also exposes the due time and the permission.
DROP VIEW v_reservations;
CREATE VIEW v_reservations AS
SELECT r.id,
       r.borrow_date,
       r.actual_return_date,
       r.approved,
       i.name AS item_name,
       iu.id AS item_unit_id,
       u.id AS user_id,
       c.name AS course_name,
       l.name AS lab_name,
       t.day_of_week,
       t.start_time,
       t.end_time,
       i.kit_type_id,
       r.return_flag,
       r.due_at,
       r.permission_id,
       r.timetable_id,
       t.teacher_id,
       (r.actual_return_date IS NULL AND r.due_at < NOW()) AS is_overdue
  FROM reservations r
  JOIN item_units iu   ON iu.id = r.item_unit_id
  JOIN items i         ON i.id = iu.item_id
  JOIN users u         ON u.id::text = r.user_id::text
  LEFT JOIN timetable t ON t.id = r.timetable_id
  LEFT JOIN courses c  ON c.id = t.course_id
  LEFT JOIN labs l     ON l.id = iu.lab_id;
