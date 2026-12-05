import { pool }                                   from '../config/db.js';
import { createReservation, getUserReservations,
         getAllReservations }                     from '../models/Reservation.js';
import { AppError }                               from '../utils/AppError.js';
import { parseQrToken }                           from '../utils/qrParser.js';
import { scanLog }                                from '../utils/scanLog.js';
import { requireBorrowBasis }                     from './borrowRules.js';
import { adminIds, formatLabTime, notify }        from './notifications.js';
import { notifyWatchers }                         from './watchService.js';
import { callKitModel, callSingleModel }          from './scanModelClient.js';
import { hasReturnPhoto, saveReturnPhoto }        from './returnPhotos.js';
import { writeCheckoutPhoto, removeCheckoutPhotos } from './checkoutPhotos.js';
import { evaluateSingle, isKitBorrowable,
         kitReturnFlag, singleReturnFlag }        from './scanRules.js';

const SCAN_TTL = "INTERVAL '15 minutes'";
const BORROWABLE_STATUSES = ['Available', 'Needs Checking'];
const singleThreshold = () => {
  const value = Number(process.env.SINGLE_SCAN_CONFIDENCE_THRESHOLD ?? 0.8);
  if (!(value >= 0 && value <= 1))
    throw new AppError('SINGLE_SCAN_CONFIDENCE_THRESHOLD must be between 0 and 1', 500);
  return value;
};

// ── Helpers ───────────────────────────────────────────────────────────────────
const requireToken = (qr_text) => {
  const token = parseQrToken(qr_text);
  if (!token) throw new AppError('This is not a lab item QR code', 400);
  return token;
};

const positiveId = (value, label) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new AppError(`${label} must be a positive integer`, 400);
  return id;
};

const optionalId = (value, label) =>
  value === undefined || value === null ? null : positiveId(value, label);

const UNIT_COLUMNS = `
  iu.id AS item_unit_id, iu.status, iu.qr_token, iu.lab_id,
  i.id AS item_id, i.name AS item_name, i.kit_type_id, kt.slot_count`;
const UNIT_FROM = `
  FROM item_units iu
  JOIN items i ON i.id = iu.item_id
  LEFT JOIN kit_types kt ON kt.id = i.kit_type_id`;

const findUnitByToken = async (db, token, { lock = false } = {}) => {
  const { rows } = await db.query(
    `SELECT ${UNIT_COLUMNS} ${UNIT_FROM} WHERE iu.qr_token = $1 ${lock ? 'FOR UPDATE OF iu' : ''}`,
    [token],
  );
  if (!rows[0]) throw new AppError('This QR code is not registered to any item', 404);
  return rows[0];
};

const findUnitById = async (db, id, { lock = false } = {}) => {
  const { rows } = await db.query(
    `SELECT ${UNIT_COLUMNS} ${UNIT_FROM} WHERE iu.id = $1 ${lock ? 'FOR UPDATE OF iu' : ''}`,
    [id],
  );
  if (!rows[0]) throw new AppError('Item unit not found', 404);
  return rows[0];
};

// Checkout: a single item by its QR sticker; a kit (no QR sticker) picked from the
// list by its unit id.
const findCheckoutUnit = async (db, { qr_text, kit_unit_id }, { lock = false } = {}) => {
  if (qr_text !== undefined && qr_text !== null) {
    const unit = await findUnitByToken(db, requireToken(qr_text), { lock });
    if (unit.kit_type_id !== null)
      throw new AppError('Kits have no QR code: pick the kit from the list', 400);
    return unit;
  }
  if (kit_unit_id !== undefined && kit_unit_id !== null) {
    const unit = await findUnitById(db, positiveId(kit_unit_id, 'kit_unit_id'), { lock });
    if (unit.kit_type_id === null)
      throw new AppError('This unit is a single item; scan its QR code instead', 400);
    return unit;
  }
  throw new AppError('Scan the QR code on the item', 400);
};

const assertKitConfigured = (unit) => {
  if (unit.kit_type_id !== null && !(unit.slot_count > 0))
    throw new AppError('This kit type has no valid slot count', 409);
};

const purgeExpiredScans = async () => {
  // Unredeemed scans are only useful for 15 minutes; keep a day for debugging.
  const { rows: kits } = await pool.query(
    `DELETE FROM kit_scans
      WHERE reservation_id IS NULL AND expires_at < NOW() - INTERVAL '1 day'
      RETURNING photo_file`,
  );
  const { rows: singles } = await pool.query(
    `DELETE FROM single_item_scans
      WHERE reservation_id IS NULL AND expires_at < NOW() - INTERVAL '1 day'
      RETURNING photo_file`,
  );
  await removeCheckoutPhotos([...kits, ...singles].map((row) => row.photo_file));
};

// A passing checkout scan keeps its frame for the admin (see checkoutPhotos.js):
// the file is written first, and removed again if the scan row is not.
const withCheckoutPhoto = async (purpose, imageB64, insert) => {
  const photoFile = purpose === 'checkout' ? await writeCheckoutPhoto(imageB64) : null;
  try {
    return await insert(photoFile);
  } catch (error) {
    await removeCheckoutPhotos([photoFile]);
    throw error;
  }
};

// Resolves the unit a scan frame is about. Checkout: by QR (or picked kit unit id) and
// the unit must be borrowable. Return: the unit comes from the caller's open loan;
// single items must also show their QR, kits are checked by contents only.
// Checkout scans fail fast (before any photo) when the borrow itself would be refused.
const loadScanTarget = async (body, user_id, kind) => {
  const purpose = body.purpose ?? 'checkout';
  if (purpose !== 'checkout' && purpose !== 'return')
    throw new AppError("purpose must be 'checkout' or 'return'", 400);

  if (purpose === 'checkout') {
    const unit = await findCheckoutUnit(pool, body);
    assertKitConfigured(unit);
    if (!BORROWABLE_STATUSES.includes(unit.status))
      throw new AppError('This item is not currently available to borrow', 409);
    await requireBorrowBasis(pool, { userId: user_id, itemId: unit.item_id, labId: unit.lab_id });
    return { unit, purpose };
  }

  const reservationId = positiveId(body.reservation_id, 'reservation_id');
  const { rows } = await pool.query(
    `SELECT id, item_unit_id FROM reservations
      WHERE id = $1 AND user_id = $2 AND actual_return_date IS NULL`,
    [reservationId, user_id],
  );
  if (!rows[0]) throw new AppError('You have no open loan with this id', 404);
  const unit = await findUnitById(pool, rows[0].item_unit_id);
  assertKitConfigured(unit);
  if (kind === 'single' && unit.kit_type_id === null) assertQrMatches(unit, body.qr_text);
  return { unit, purpose, reservationId };
};

function assertQrMatches(unit, qr_text) {
  const token = requireToken(qr_text);
  if (!unit.qr_token)
    throw new AppError('This item has no registered QR code; ask the lab admin', 409);
  if (unit.qr_token !== token)
    throw new AppError('This QR code does not belong to the item you are returning', 400);
}

const checkoutKitCounts = async (db, reservationId) => {
  const { rows } = await db.query(
    `SELECT empty_count, two_sensor_count FROM kit_scans
      WHERE reservation_id = $1 AND purpose = 'checkout'`,
    [reservationId],
  );
  return rows[0] ?? null;
};

// ── Public API ────────────────────────────────────────────────────────────────
export const getMyReservations = (user_id, pagination, scope) =>
  getUserReservations(user_id, pagination, scope);

export const getAdminReservations = (pagination) =>
  getAllReservations(pagination);

export const getAvailableKits = async () => {
  const { rows } = await pool.query(
    `SELECT iu.id AS unit_id, iu.status, i.id AS item_id,
            i.name AS item_name, kt.id AS kit_type_id,
            kt.name AS kit_type_name, kt.slot_count
     FROM item_units iu
     JOIN items i ON i.id = iu.item_id
     JOIN kit_types kt ON kt.id = i.kit_type_id
     WHERE iu.status IN ('Available', 'Needs Checking')
     ORDER BY i.name, iu.id`,
  );
  return rows;
};

export const resolveUnit = async ({ qr_text }) => {
  const unit = await findUnitByToken(pool, requireToken(qr_text));
  return {
    item_unit_id: unit.item_unit_id,
    item_id: unit.item_id,
    is_kit: unit.kit_type_id !== null,
    item_name: unit.item_name,
    status: unit.status,
    slot_count: unit.slot_count ?? null,
  };
};

export const verifyKitFrame = async (body, user_id) => {
  const { unit, purpose, reservationId } = await loadScanTarget(body, user_id, 'kit');
  if (unit.kit_type_id === null)
    throw new AppError('This QR code identifies a single item, not a kit', 400);
  const persist = body.persist_scan === true;
  if (purpose === 'return') await saveReturnPhoto(reservationId, body.image_b64, { official: persist });

  const result = await callKitModel(unit.slot_count, body.image_b64, { official: persist });

  let returnFlag = null;
  let confirmable;
  if (purpose === 'checkout') {
    confirmable = isKitBorrowable(result);
  } else {
    returnFlag = kitReturnFlag(result, await checkoutKitCounts(pool, reservationId));
    confirmable = returnFlag === null;
  }

  let kitScanId = null;
  // Only a scan that passed is kept: borrowing or returning needs one.
  if (persist && confirmable) {
    const { rows } = await withCheckoutPhoto(purpose, body.image_b64, (photoFile) => pool.query(
      `INSERT INTO kit_scans (
         kit_unit_id, user_id, purpose, empty_count, sensor_count, two_sensor_count,
         expected_slots, status, confidence, confidence_threshold, model_version, expires_at,
         photo_file
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW() + ${SCAN_TTL}, $12)
       RETURNING id`,
      [
        unit.item_unit_id, user_id, purpose,
        result.empty_count, result.sensor_count, result.two_sensor_count,
        result.expected_slots, result.status, result.confidence,
        result.confidence_threshold, result.model_version, photoFile,
      ],
    ));
    kitScanId = rows[0].id;
    await purgeExpiredScans();
  }

  return {
    ...result,
    item_unit_id: unit.item_unit_id,
    purpose,
    confirmable,
    fully_empty: result.empty_count >= result.expected_slots,
    return_flag: returnFlag,
    kit_scan_id: kitScanId,
  };
};

export const verifySingleFrame = async (body, user_id) => {
  const { unit, purpose, reservationId } = await loadScanTarget(body, user_id, 'single');
  if (unit.kit_type_id !== null)
    throw new AppError('This QR code identifies a kit, not a single item', 400);
  const persist = body.persist_scan === true;
  if (purpose === 'return') await saveReturnPhoto(reservationId, body.image_b64, { official: persist });
  const threshold = singleThreshold();

  const model = await callSingleModel(body.image_b64, { official: persist });
  // Raw boxes explain an "unsure": e.g. no QR-code box, two item boxes, low confidence.
  scanLog('single.detections', {
    expected: unit.item_name,
    threshold,
    boxes: model.detections.map((d) => `${d.class_name}@${d.confidence.toFixed(2)}`),
  });
  const evaluation = evaluateSingle(model.detections, unit.item_name, threshold);
  const returnFlag = purpose === 'return' ? singleReturnFlag(evaluation) : null;
  const confirmable = evaluation.status === 'success';

  let singleScanId = null;
  if (persist && confirmable) {
    const { rows } = await withCheckoutPhoto(purpose, body.image_b64, (photoFile) => pool.query(
      `INSERT INTO single_item_scans (
         item_unit_id, user_id, purpose, status, detected_item_class, detected_item_id,
         item_confidence, qr_confidence, confidence_threshold, model_version, expires_at,
         photo_file
       )
       VALUES ($1, $2, $3, $4, $5::text,
               (SELECT id FROM items WHERE name = $5::text),
               $6, $7, $8, $9, NOW() + ${SCAN_TTL}, $10)
       RETURNING id`,
      [
        unit.item_unit_id, user_id, purpose, evaluation.status,
        evaluation.detected_item_class, evaluation.item_confidence,
        evaluation.qr_confidence, threshold, model.model_version, photoFile,
      ],
    ));
    singleScanId = rows[0].id;
    await purgeExpiredScans();
  }

  return {
    ...evaluation,
    item_unit_id: unit.item_unit_id,
    purpose,
    confirmable,
    return_flag: returnFlag,
    confidence_threshold: threshold,
    model_version: model.model_version,
    single_scan_id: singleScanId,
  };
};

const classTeacher = async (db, timetableId) => {
  if (!timetableId) return null;
  const { rows } = await db.query('SELECT teacher_id FROM timetable WHERE id = $1', [timetableId]);
  return rows[0]?.teacher_id ?? null;
};

const notifyBorrowed = async (client, { reservation, unit, userId, basis }) => {
  const due = formatLabTime(reservation.due_at);
  const data = { reservation_id: reservation.id, item_unit_id: unit.item_unit_id, due_at: reservation.due_at };
  await notify(client, [userId], {
    type: 'borrowed', title: `You borrowed ${unit.item_name}`,
    body: `Unit ${unit.item_unit_id}. Return it by ${due}.`, data,
  });
  const teacher = await classTeacher(client, basis.timetableId);
  if (teacher && teacher !== userId) {
    await notify(client, [teacher], {
      type: 'student_borrowed', title: `${userId} borrowed ${unit.item_name}`,
      body: `Unit ${unit.item_unit_id}, due ${due}.`, data: { ...data, student_id: userId },
    });
  }
  await notify(client, await adminIds(client), {
    type: 'admin_borrowed', title: `${userId} borrowed ${unit.item_name}`,
    body: `Unit ${unit.item_unit_id} at ${formatLabTime(reservation.borrow_date ?? new Date())}, due ${due}`
      + (basis.kind === 'permission' ? ' (approved request)' : '') + '.',
    data: { ...data, user_id: userId },
  });
};

const FLAG_TEXT = {
  unsure: 'the return scan was not clear',
  wrong: 'the return scan did not match',
  count_mismatch: 'kit contents differ from checkout',
  scan_unavailable: 'returned without a scan',
};

const notifyReturned = async (client, { closed, unit, userId }) => {
  const late = new Date(closed.actual_return_date) > new Date(closed.due_at);
  const data = {
    reservation_id: closed.id, item_unit_id: unit.item_unit_id,
    late, return_flag: closed.return_flag,
  };
  const timing = late ? `late (due ${formatLabTime(closed.due_at)})` : 'on time';
  await notify(client, [userId], {
    type: 'returned', title: `You returned ${unit.item_name} ${late ? 'late' : 'on time'}`,
    body: closed.return_flag
      ? `The lab admin will check it because ${FLAG_TEXT[closed.return_flag]}.`
      : 'The lab admin will check it shortly.',
    data,
  });
  const teacher = await classTeacher(client, closed.timetable_id);
  if (teacher && teacher !== userId) {
    await notify(client, [teacher], {
      type: 'student_returned', title: `${userId} returned ${unit.item_name} ${timing}`,
      data: { ...data, student_id: userId },
    });
  }
  await notify(client, await adminIds(client), {
    type: 'return_check', title: `Check return: ${unit.item_name} unit ${unit.item_unit_id}`,
    body: `${userId} returned it ${timing}`
      + (closed.return_flag ? `; flagged: ${FLAG_TEXT[closed.return_flag]}` : '') + '.',
    data: { ...data, user_id: userId },
  });
};

export const makeReservation = async ({ qr_text, kit_unit_id, kit_scan_id, single_scan_id }, user_id) => {
  const kitScanId = optionalId(kit_scan_id, 'kit_scan_id');
  const singleScanId = optionalId(single_scan_id, 'single_scan_id');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const unit = await findCheckoutUnit(client, { qr_text, kit_unit_id }, { lock: true });
    if (unit.status === 'Broken')
      throw new AppError('This device is broken and cannot be borrowed', 400);
    if (unit.status === 'Borrowed')
      throw new AppError('Device is already being borrowed', 409);

    let scanTable;
    let scanId;
    if (unit.kit_type_id !== null) {
      if (singleScanId !== null)
        throw new AppError('A single-item scan cannot be used to borrow a kit', 400);
      if (kitScanId === null)
        throw new AppError('A verified kit scan is required to borrow this kit', 400);
      const { rows } = await client.query(
        `SELECT id, status, empty_count, expected_slots FROM kit_scans
          WHERE id = $1 AND kit_unit_id = $2 AND user_id = $3 AND purpose = 'checkout'
            AND reservation_id IS NULL AND expires_at > NOW()
          FOR UPDATE`,
        [kitScanId, unit.item_unit_id, user_id],
      );
      if (!rows[0])
        throw new AppError('Kit scan is missing or expired; scan the kit again', 409);
      if (!isKitBorrowable(rows[0]))
        throw new AppError('A completely empty kit cannot be borrowed', 400);
      scanTable = 'kit_scans';
      scanId = rows[0].id;
    } else {
      if (kitScanId !== null)
        throw new AppError('A kit scan cannot be used to borrow a single item', 400);
      if (singleScanId === null)
        throw new AppError('A verified single-item scan is required to borrow this item', 400);
      const { rows } = await client.query(
        `SELECT id FROM single_item_scans
          WHERE id = $1 AND item_unit_id = $2 AND user_id = $3 AND purpose = 'checkout'
            AND status = 'success' AND reservation_id IS NULL AND expires_at > NOW()
          FOR UPDATE`,
        [singleScanId, unit.item_unit_id, user_id],
      );
      if (!rows[0])
        throw new AppError('Single-item scan is missing or expired; scan the item again', 409);
      scanTable = 'single_item_scans';
      scanId = rows[0].id;
    }

    // A class period of theirs (due at its end) or an approved window (due at its end).
    const basis = await requireBorrowBasis(client, {
      userId: user_id, itemId: unit.item_id, labId: unit.lab_id,
    });

    const reservation = await createReservation(client, {
      item_unit_id: unit.item_unit_id,
      user_id,
      timetable_id: basis.timetableId,
      permission_id: basis.permissionId,
      due_at: basis.dueAt,
    });
    if (!reservation) throw new AppError('Device is already being borrowed by another user', 409);

    await client.query(
      `UPDATE ${scanTable} SET reservation_id = $1, confirmed_at = NOW() WHERE id = $2`,
      [reservation.id, scanId],
    );
    await client.query(
      `UPDATE item_units SET status = 'Borrowed' WHERE id = $1`,
      [unit.item_unit_id],
    );

    await notifyBorrowed(client, { reservation, unit, userId: user_id, basis });

    await client.query('COMMIT');
    return reservation;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// Closes the caller's open loan. The unit comes from the reservation; a single item's
// scanned QR must match it (kits are checked by contents only), and the return scan
// (if any) decides the flag. A missing or failed
// scan never blocks the return: the loan closes with a flag for the admin.
export const returnItem = async (
  { reservation_id, qr_text, kit_scan_id, single_scan_id },
  user_id,
) => {
  const reservationId = positiveId(reservation_id, 'reservation id');
  const kitScanId = optionalId(kit_scan_id, 'kit_scan_id');
  const singleScanId = optionalId(single_scan_id, 'single_scan_id');
  if (kitScanId !== null && singleScanId !== null)
    throw new AppError('Send either a kit scan or a single-item scan, not both', 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: reservationRows } = await client.query(
      `SELECT id, item_unit_id FROM reservations
        WHERE id = $1 AND user_id = $2 AND actual_return_date IS NULL
        FOR UPDATE`,
      [reservationId, user_id],
    );
    const reservation = reservationRows[0];
    if (!reservation) throw new AppError('You have no open loan with this id', 404);
    if (kitScanId === null && singleScanId === null)
      throw new AppError('Scan the item to return it', 400);

    const { rows: unitRows } = await client.query(
      `SELECT ${UNIT_COLUMNS} ${UNIT_FROM} WHERE iu.id = $1 FOR UPDATE OF iu`,
      [reservation.item_unit_id],
    );
    const unit = unitRows[0];
    const isKit = unit.kit_type_id !== null;
    if (!isKit) assertQrMatches(unit, qr_text);
    if (isKit && singleScanId !== null)
      throw new AppError('A single-item scan cannot be used to return a kit', 400);
    if (!isKit && kitScanId !== null)
      throw new AppError('A kit scan cannot be used to return a single item', 400);
    // The admin checks the return from the photo taken while scanning it.
    if (!(await hasReturnPhoto(client, reservation.id)))
      throw new AppError('Scan the item first: the lab admin needs a photo of what you returned', 409);

    // A return needs a scan that passed (the app offers no way around it).
    let returnFlag;
    let scanTable;
    let scanId;
    if (isKit) {
      const { rows } = await client.query(
        `SELECT id, status, empty_count, two_sensor_count FROM kit_scans
          WHERE id = $1 AND kit_unit_id = $2 AND user_id = $3 AND purpose = 'return'
            AND reservation_id IS NULL AND expires_at > NOW()
          FOR UPDATE`,
        [kitScanId, unit.item_unit_id, user_id],
      );
      if (!rows[0]) throw new AppError('Return scan is missing or expired; scan again', 409);
      returnFlag = kitReturnFlag(rows[0], await checkoutKitCounts(client, reservation.id));
      scanTable = 'kit_scans';
      scanId = rows[0].id;
    } else {
      const { rows } = await client.query(
        `SELECT id, status FROM single_item_scans
          WHERE id = $1 AND item_unit_id = $2 AND user_id = $3 AND purpose = 'return'
            AND reservation_id IS NULL AND expires_at > NOW()
          FOR UPDATE`,
        [singleScanId, unit.item_unit_id, user_id],
      );
      if (!rows[0]) throw new AppError('Return scan is missing or expired; scan again', 409);
      returnFlag = singleReturnFlag(rows[0]);
      scanTable = 'single_item_scans';
      scanId = rows[0].id;
    }
    if (returnFlag !== null)
      throw new AppError(`The return scan did not pass (${FLAG_TEXT[returnFlag]}); scan again`, 409);

    const { rows: closed } = await client.query(
      `UPDATE reservations
          SET actual_return_date = NOW(), return_flag = $2
        WHERE id = $1
        RETURNING *`,
      [reservation.id, returnFlag],
    );
    await client.query(
      `UPDATE ${scanTable} SET reservation_id = $1, confirmed_at = NOW() WHERE id = $2`,
      [reservation.id, scanId],
    );
    // The admin verifies condition before the unit goes back to Available.
    await client.query(
      `UPDATE item_units SET status = 'Needs Checking' WHERE id = $1`,
      [unit.item_unit_id],
    );

    await notifyReturned(client, { closed: closed[0], unit, userId: user_id });

    await client.query('COMMIT');
    return closed[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

export const registerUnitQrToken = async (itemUnitId, { qr }) => {
  const id = positiveId(itemUnitId, 'item unit id');
  let token = null;
  if (qr !== null) {
    token = typeof qr === 'string' && /^[A-Za-z0-9]{8}$/.test(qr.trim())
      ? qr.trim()
      : parseQrToken(qr);
    if (!token)
      throw new AppError('qr must be a q.me-qr.com link, an 8-character token, or null', 400);
  }
  const unit = await findUnitById(pool, id);
  if (unit.kit_type_id !== null && token !== null)
    throw new AppError('Kits have no QR sticker: students pick them from the list', 400);
  try {
    const { rows } = await pool.query(
      `UPDATE item_units SET qr_token = $1 WHERE id = $2 RETURNING id, item_id, status, qr_token`,
      [token, id],
    );
    if (!rows[0]) throw new AppError('Item unit not found', 404);
    return rows[0];
  } catch (error) {
    if (error.code === '23505')
      throw new AppError('This QR code is already registered to another unit', 409);
    throw error;
  }
};

// Admin check after a return: approve (unit back to Available) or report an issue
// (unit Broken). One transaction; a flagged return tells the borrower the outcome.
export const resolveReturn = async (reservationId, { approved }) => {
  const id = positiveId(reservationId, 'reservation id');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE reservations SET approved = $2
        WHERE id = $1 AND approved IS NULL AND actual_return_date IS NOT NULL
        RETURNING *`,
      [id, approved],
    );
    const reservation = rows[0];
    if (!reservation) throw new AppError('Reservation not found or already processed', 400);
    const { rows: unitRows } = await client.query(
      `UPDATE item_units iu SET status = $2
         FROM items i
        WHERE iu.id = $1 AND i.id = iu.item_id
        RETURNING iu.id, iu.item_id, i.name AS item_name`,
      [reservation.item_unit_id, approved ? 'Available' : 'Broken'],
    );
    // Back in stock after the check: tell everyone waiting for this item.
    if (approved && unitRows[0]) await notifyWatchers(client, unitRows[0].item_id);
    if (reservation.return_flag) {
      await notify(client, [reservation.user_id], {
        type: 'return_resolved',
        title: `Your return of ${unitRows[0]?.item_name ?? 'an item'} was checked`,
        body: approved
          ? 'The lab admin checked it and everything is fine.'
          : 'The lab admin found a problem with it and may contact you.',
        data: { reservation_id: reservation.id, approved, return_flag: reservation.return_flag },
      });
    }
    await client.query('COMMIT');
    return reservation;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};
