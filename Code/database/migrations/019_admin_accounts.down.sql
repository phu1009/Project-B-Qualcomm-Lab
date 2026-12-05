-- Admin-made accounts stay, but are no longer told apart from the others.
ALTER TABLE users DROP COLUMN created_by;
