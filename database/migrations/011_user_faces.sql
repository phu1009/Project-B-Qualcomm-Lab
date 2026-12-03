-- Registered face images live in FACE_STORAGE_DIR under server-generated names;
-- this table maps each user to their file. Deleting the user deletes the row (the
-- backend also removes the file, and sweeps files with no row at startup).
CREATE TABLE user_faces (
  user_id    VARCHAR(255) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  file_name  TEXT NOT NULL UNIQUE
             CONSTRAINT user_faces_file_name_check
             CHECK (file_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
