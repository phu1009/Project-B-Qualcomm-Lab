DROP TABLE kiosk_events;
DROP TABLE attendance_tokens;
DROP INDEX attendance_session_key;
ALTER TABLE attendance DROP COLUMN kiosk_at;
ALTER TABLE attendance DROP COLUMN session_date;
