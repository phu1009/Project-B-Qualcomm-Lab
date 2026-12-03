// When may someone borrow, and when is it due?
//
// 1. During a class period of theirs (enrolled student, or the class's teacher)
//    whose course uses the item: due at the end of that period today.
// 2. Otherwise, inside an approved permission window for that item type or for
//    the unit's lab: due at the end of the window.
// 3. Otherwise refused with code 'request_required' so the app can open the
//    request form.
// Times are compared in the lab's time zone (LAB_TIMEZONE).
import { AppError } from '../utils/AppError.js';

export const labTimeZone = () => process.env.LAB_TIMEZONE || 'Asia/Bangkok';

export const findBorrowBasis = async (db, { userId, itemId, labId }) => {
  const timeZone = labTimeZone();
  const { rows: slots } = await db.query(
    `SELECT t.id AS timetable_id,
            (((NOW() AT TIME ZONE $3)::date + t.end_time) AT TIME ZONE $3) AS due_at
       FROM timetable t
       JOIN course_item ci ON ci.course_id = t.course_id AND ci.item_id = $2
      WHERE (t.teacher_id = $1
             OR EXISTS (SELECT 1 FROM timetable_user tu
                         WHERE tu.timetable_id = t.id AND tu.user_id = $1))
        AND t.day_of_week = EXTRACT(DOW FROM (NOW() AT TIME ZONE $3))
        AND (NOW() AT TIME ZONE $3)::time BETWEEN t.start_time AND t.end_time
      ORDER BY t.end_time DESC
      LIMIT 1`,
    [userId, itemId, timeZone],
  );
  if (slots[0]) {
    return { kind: 'class', timetableId: slots[0].timetable_id, permissionId: null, dueAt: slots[0].due_at };
  }

  const { rows: windows } = await db.query(
    `SELECT id, ends_at
       FROM borrow_permissions
      WHERE user_id = $1
        AND NOW() >= starts_at AND NOW() < ends_at
        AND (item_id = $2 OR (lab_id IS NOT NULL AND lab_id = $3))
      ORDER BY ends_at DESC
      LIMIT 1`,
    [userId, itemId, labId ?? null],
  );
  if (windows[0]) {
    return { kind: 'permission', timetableId: null, permissionId: windows[0].id, dueAt: windows[0].ends_at };
  }
  return null;
};

export const requireBorrowBasis = async (db, args) => {
  const basis = await findBorrowBasis(db, args);
  if (!basis) {
    throw new AppError(
      'You have no class using this item right now. Borrowing outside class needs an approved request.',
      403,
      'request_required',
    );
  }
  return basis;
};
