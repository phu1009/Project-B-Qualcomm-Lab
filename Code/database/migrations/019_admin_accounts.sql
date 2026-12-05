-- Accounts the lab admin creates (students or teachers who are not in the school
-- directory). created_by is the admin who made it; NULL for everyone else (accounts
-- created at first login or at face registration). reset:demo keeps these, and the
-- directory class sync never removes them from a class list.
ALTER TABLE users ADD COLUMN created_by VARCHAR(255);
