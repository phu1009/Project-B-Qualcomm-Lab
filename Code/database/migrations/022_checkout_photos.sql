-- The photo taken while a borrower scanned an item to borrow it, so the admin can put
-- it next to the return photos (Returns to check). Only a borrow scan that passed is
-- kept, with its frame as <uuid>.jpg in CHECKOUT_PHOTO_DIR; the file goes when an
-- unused scan expires.
ALTER TABLE single_item_scans ADD COLUMN IF NOT EXISTS photo_file TEXT UNIQUE;
ALTER TABLE kit_scans ADD COLUMN IF NOT EXISTS photo_file TEXT UNIQUE;
