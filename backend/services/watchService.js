// Item catalog with availability, "notify me" watches, and the hook that tells
// watchers when a unit becomes Available after the admin's check.
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { notify } from './notifications.js';

const BORROWABLE = ['Available', 'Needs Checking'];

const itemId = (value) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError('item id must be a positive integer', 400);
  return id;
};

export const getCatalog = async (userId) => {
  const { rows } = await pool.query(
    `SELECT i.id, i.name, i.kit_type_id,
            COUNT(iu.id)::int AS total_units,
            COUNT(iu.id) FILTER (WHERE iu.status = ANY($2::text[]))::int AS available_units,
            EXISTS (SELECT 1 FROM item_watches w
                     WHERE w.item_id = i.id AND w.user_id = $1 AND w.notified_at IS NULL) AS watching
       FROM items i
       LEFT JOIN item_units iu ON iu.item_id = i.id
      GROUP BY i.id
      ORDER BY i.name`,
    [userId, BORROWABLE],
  );
  return rows;
};

export const watchItem = async (userId, id) => {
  const item = itemId(id);
  const { rows } = await pool.query(
    `SELECT i.id,
            COUNT(iu.id) FILTER (WHERE iu.status = ANY($2::text[]))::int AS available_units
       FROM items i LEFT JOIN item_units iu ON iu.item_id = i.id
      WHERE i.id = $1 GROUP BY i.id`,
    [item, BORROWABLE],
  );
  if (!rows[0]) throw new AppError('Item not found', 404);
  if (rows[0].available_units > 0) throw new AppError('This item is available now; no need to wait', 409);
  await pool.query(
    `INSERT INTO item_watches (user_id, item_id) VALUES ($1, $2)
     ON CONFLICT (user_id, item_id) WHERE notified_at IS NULL DO NOTHING`,
    [userId, item],
  );
  return { item_id: item, watching: true };
};

export const unwatchItem = async (userId, id) => {
  const item = itemId(id);
  await pool.query(
    'DELETE FROM item_watches WHERE user_id = $1 AND item_id = $2 AND notified_at IS NULL',
    [userId, item],
  );
  return { item_id: item, watching: false };
};

// Call inside the transaction that made a unit of `itemId` Available.
export const notifyWatchers = async (db, itemIdValue) => {
  const { rows } = await db.query(
    `UPDATE item_watches w SET notified_at = NOW()
       FROM items i
      WHERE w.item_id = $1 AND w.notified_at IS NULL AND i.id = w.item_id
      RETURNING w.user_id, i.name`,
    [itemIdValue],
  );
  if (rows.length === 0) return 0;
  return notify(db, rows.map((row) => row.user_id), {
    type: 'item_available', title: `${rows[0].name} is available`,
    body: 'A unit is back in the lab. It is not held for you: first to borrow gets it.',
    data: { item_id: itemIdValue },
  });
};

// Admin edits a unit (lab / status). Becoming Available tells the watchers, in
// the same transaction.
export const updateUnitAndNotify = async (unitId, { labId, status }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: before } = await client.query(
      'SELECT status, item_id FROM item_units WHERE id = $1 FOR UPDATE', [unitId],
    );
    if (!before[0]) { await client.query('ROLLBACK'); return null; }
    const { rows } = await client.query(
      `UPDATE item_units
          SET lab_id = COALESCE($1, lab_id), status = COALESCE($2, status)
        WHERE id = $3 RETURNING *`,
      [labId ?? null, status ?? null, unitId],
    );
    if (rows[0].status === 'Available' && before[0].status !== 'Available')
      await notifyWatchers(client, rows[0].item_id);
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
