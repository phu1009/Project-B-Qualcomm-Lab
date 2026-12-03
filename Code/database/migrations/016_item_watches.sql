-- "Notify me" on out-of-stock items. When a unit of the item becomes Available
-- after the admin's check, every active watcher is notified at once and the watch
-- is marked notified. No hold, no queue.
CREATE TABLE item_watches (
  id          SERIAL PRIMARY KEY,
  user_id     VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ
);
-- One active watch per user and item; notified ones stay as history.
CREATE UNIQUE INDEX item_watches_active_idx ON item_watches (user_id, item_id) WHERE notified_at IS NULL;
CREATE INDEX item_watches_item_idx ON item_watches (item_id) WHERE notified_at IS NULL;
