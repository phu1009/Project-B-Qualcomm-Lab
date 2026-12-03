-- Teachers: a third role, and each class slot can name its teacher.
-- teacher_id has no foreign key on purpose: classes come from the mock directory
-- and are synced at startup, before the teacher has ever logged in (users rows
-- are only created on first login). timetable_user.user_id works the same way.
INSERT INTO roles (name)
SELECT 'teacher' WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'teacher');

ALTER TABLE timetable ADD COLUMN teacher_id VARCHAR(255);
CREATE INDEX timetable_teacher_idx ON timetable (teacher_id) WHERE teacher_id IS NOT NULL;

-- Stable id for slots synced from the mock directory (NULL for admin-made classes).
ALTER TABLE timetable ADD COLUMN external_key TEXT;
ALTER TABLE timetable ADD CONSTRAINT timetable_external_key_key UNIQUE (external_key);
