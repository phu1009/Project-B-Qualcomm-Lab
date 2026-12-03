DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'teacher') THEN
    RAISE EXCEPTION 'teacher accounts exist; remove them before reverting 012';
  END IF;
END $$;

ALTER TABLE timetable DROP COLUMN external_key;
DROP INDEX timetable_teacher_idx;
ALTER TABLE timetable DROP COLUMN teacher_id;
DELETE FROM roles WHERE name = 'teacher';
