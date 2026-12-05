-- Photos taken while a borrower scanned an item to return it, for the admin's
-- Returns to check page. 'official' = the frame of a confirmed scan (newest few kept);
-- 'latest' = the last preview frame (one per loan), so a return made while the item
-- model was down still has a picture. Files live in RETURN_PHOTO_DIR.
CREATE TABLE return_photos (
  id SERIAL PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('official', 'latest')),
  file_name TEXT NOT NULL UNIQUE,
  taken_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX return_photos_one_latest ON return_photos (reservation_id) WHERE kind = 'latest';
CREATE INDEX return_photos_reservation_idx ON return_photos (reservation_id, taken_at);

