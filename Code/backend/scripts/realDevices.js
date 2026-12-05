// Real lab equipment for the demo, replacing the placeholder items (device_1, ...)
// that came with the original database dump.
//
// Single items: one per class of the single-item model (scan_weights/single_classes.json),
// named exactly like the class so a scan's detected class matches the borrowed item.
// Kit: one 36-slot sensor kit box (classes sensor / 2xsensor / empty).
// Each item gets UNITS_PER_ITEM units in the first lab; their QR stickers are
// registered afterwards on the admin web (QR stickers page).
//
// Safe to run repeatedly: existing items, units and stickers are kept.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SINGLE_CLASSES = path.join(here, '..', 'services', 'face', 'scan_weights', 'single_classes.json');
const QR_CLASS = 'QR-code';
const UNITS_PER_ITEM = 1;

export const KIT_TYPE = { name: 'Sensor kit (6x6)', slot_count: 36 };
export const KIT_ITEM = 'Sensor Kit';
const PLACEHOLDER_ITEM = '^device_[0-9]+$';
// The two labs, in id order: the base data calls them "Lab 1" and "Lab 2". The
// real boards live in the first one. A name the admin already changed is kept.
export const LAB_NAMES = ['Qualcomm Lab', 'Asia Lab'];
const PLACEHOLDER_LAB = /^Lab \d+$/;

export const renameLabs = async (db) => {
  const { rows } = await db.query('SELECT id, name FROM labs ORDER BY id');
  let renamed = 0;
  for (const [i, lab] of rows.slice(0, LAB_NAMES.length).entries()) {
    if (!PLACEHOLDER_LAB.test(lab.name ?? '') || lab.name === LAB_NAMES[i]) continue;
    await db.query('UPDATE labs SET name = $2 WHERE id = $1', [lab.id, LAB_NAMES[i]]);
    renamed += 1;
  }
  return renamed;
};

export const singleItemNames = async (file = SINGLE_CLASSES) => {
  const { classes } = JSON.parse(await readFile(file, 'utf8'));
  return Object.keys(classes)
    .sort((a, b) => Number(a) - Number(b))
    .map((id) => classes[id])
    .filter((name) => name !== QR_CLASS);
};

// Removes the dump's placeholder items and the all-day "00:00-23:59" test slots,
// with the old test loans and scans that point at them.
const removePlaceholders = async (db) => {
  const { rows: units } = await db.query(
    `SELECT iu.id FROM item_units iu JOIN items i ON i.id = iu.item_id WHERE i.name ~ $1`,
    [PLACEHOLDER_ITEM],
  );
  const unitIds = units.map((u) => u.id);
  if (unitIds.length) {
    const { rows: loans } = await db.query(
      'SELECT id FROM reservations WHERE item_unit_id = ANY($1::int[])', [unitIds]);
    const loanIds = loans.map((r) => r.id);
    await db.query(
      `DELETE FROM single_item_scans
        WHERE item_unit_id = ANY($1::int[]) OR reservation_id = ANY($2::int[])`, [unitIds, loanIds]);
    await db.query(
      `DELETE FROM kit_scans
        WHERE kit_unit_id = ANY($1::int[]) OR reservation_id = ANY($2::int[])`, [unitIds, loanIds]);
    await db.query('DELETE FROM reservations WHERE id = ANY($1::int[])', [loanIds]);
  }
  await db.query(
    `DELETE FROM single_item_scans s USING items i
      WHERE s.detected_item_id = i.id AND i.name ~ $1`, [PLACEHOLDER_ITEM]);
  const { rowCount: items } = await db.query('DELETE FROM items WHERE name ~ $1', [PLACEHOLDER_ITEM]);
  const { rowCount: slots } = await db.query(
    `DELETE FROM timetable t
      WHERE t.start_time = '00:00' AND t.end_time = '23:59' AND t.external_key IS NULL
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.timetable_id = t.id)`);
  return { items, slots };
};

const ensureItem = async (db, name, kitTypeId, labId) => {
  const { rows } = await db.query(
    `INSERT INTO items (name, kit_type_id) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET kit_type_id = COALESCE(items.kit_type_id, EXCLUDED.kit_type_id)
     RETURNING id`,
    [name, kitTypeId],
  );
  const itemId = rows[0].id;
  const { rows: count } = await db.query(
    'SELECT COUNT(*)::int AS n FROM item_units WHERE item_id = $1', [itemId]);
  for (let i = count[0].n; i < UNITS_PER_ITEM; i += 1) {
    await db.query(
      `INSERT INTO item_units (item_id, lab_id, status) VALUES ($1, $2, 'Available')`,
      [itemId, labId],
    );
  }
  return itemId;
};

export const syncRealDevices = async (db) => {
  const removed = await removePlaceholders(db);

  const labsRenamed = await renameLabs(db);
  const { rows: labs } = await db.query('SELECT id FROM labs ORDER BY id LIMIT 1');
  const labId = labs[0]?.id ?? null;

  const names = await singleItemNames();
  for (const name of names) await ensureItem(db, name, null, labId);

  // Reuse a kit item the database already has (any name); only create the
  // 36-slot "Sensor Kit" when there is none, so a second kit never appears.
  const { rows: kits } = await db.query(
    'SELECT name, kit_type_id FROM items WHERE kit_type_id IS NOT NULL ORDER BY id LIMIT 1');
  if (kits.length) {
    await ensureItem(db, kits[0].name, kits[0].kit_type_id, labId);
  } else {
    let { rows: kitTypes } = await db.query(
      'SELECT id FROM kit_types WHERE name = $1', [KIT_TYPE.name]);
    if (!kitTypes.length) {
      ({ rows: kitTypes } = await db.query(
        'INSERT INTO kit_types (name, slot_count) VALUES ($1, $2) RETURNING id',
        [KIT_TYPE.name, KIT_TYPE.slot_count]));
    }
    await ensureItem(db, KIT_ITEM, kitTypes[0].id, labId);
  }

  return { removed, items: names.length + 1, labsRenamed };
};
