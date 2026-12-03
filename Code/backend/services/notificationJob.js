// Time-based notifications, run every minute by index.js (and directly by tests).
// Each one carries a dedupe key, so running the job again never repeats it.
//
//   overdue     past due_at, still open        -> borrower, their teacher, admins
//   due_soon    due within DUE_SOON_MINUTES    -> borrower
//   class_soon  a class slot starts within 60' -> its students and its teacher
import { pool } from '../config/db.js';
import { labTimeZone } from './borrowRules.js';
import { adminIds, formatLabTime, notify } from './notifications.js';

const dueSoonMinutes = () => Number(process.env.DUE_SOON_MINUTES) || 15;
const CLASS_SOON_MINUTES = 60;

const overdue = async (client, admins) => {
  const { rows } = await client.query(
    `SELECT r.id, r.user_id, r.due_at, i.name AS item_name, t.teacher_id
       FROM reservations r
       JOIN item_units iu ON iu.id = r.item_unit_id
       JOIN items i       ON i.id = iu.item_id
       LEFT JOIN timetable t ON t.id = r.timetable_id
      WHERE r.actual_return_date IS NULL AND r.due_at < NOW()`,
  );
  let sent = 0;
  for (const loan of rows) {
    const key = `overdue:${loan.id}`;
    const due = formatLabTime(loan.due_at);
    const data = { reservation_id: loan.id, due_at: loan.due_at };
    sent += await notify(client, [loan.user_id], {
      type: 'overdue', title: `${loan.item_name} is overdue`,
      body: `It was due at ${due}. Please return it to the lab.`, data, dedupeKey: key,
    });
    if (loan.teacher_id && loan.teacher_id !== loan.user_id) {
      sent += await notify(client, [loan.teacher_id], {
        type: 'student_overdue', title: `${loan.user_id} has not returned ${loan.item_name}`,
        body: `Due at ${due}.`, data: { ...data, student_id: loan.user_id }, dedupeKey: key,
      });
    }
    sent += await notify(client, admins, {
      type: 'admin_overdue', title: `Overdue: ${loan.item_name} (${loan.user_id})`,
      body: `Due at ${due}.`, data: { ...data, user_id: loan.user_id }, dedupeKey: key,
    });
  }
  return sent;
};

const dueSoon = async (client) => {
  const { rows } = await client.query(
    `SELECT r.id, r.user_id, r.due_at, i.name AS item_name
       FROM reservations r
       JOIN item_units iu ON iu.id = r.item_unit_id
       JOIN items i       ON i.id = iu.item_id
      WHERE r.actual_return_date IS NULL
        AND r.due_at >= NOW() AND r.due_at <= NOW() + make_interval(mins => $1)`,
    [dueSoonMinutes()],
  );
  let sent = 0;
  for (const loan of rows) {
    sent += await notify(client, [loan.user_id], {
      type: 'due_soon', title: `${loan.item_name} is due soon`,
      body: `Return it by ${formatLabTime(loan.due_at)}.`,
      data: { reservation_id: loan.id, due_at: loan.due_at }, dedupeKey: `due_soon:${loan.id}`,
    });
  }
  return sent;
};

const classSoon = async (client) => {
  // Slots later today (lab time) that start within the next hour. The key names
  // the date, so a weekly slot notifies once per week.
  const { rows } = await client.query(
    `WITH now_local AS (SELECT NOW() AT TIME ZONE $1 AS ts)
     SELECT t.id, t.start_time, t.teacher_id, c.name AS course_name,
            to_char((SELECT ts FROM now_local), 'YYYY-MM-DD') AS local_date,
            ARRAY(SELECT tu.user_id FROM timetable_user tu WHERE tu.timetable_id = t.id) AS student_ids
       FROM timetable t
       JOIN courses c ON c.id = t.course_id
      WHERE t.day_of_week = EXTRACT(DOW FROM (SELECT ts FROM now_local))
        AND t.start_time >  (SELECT ts FROM now_local)::time
        AND t.start_time <= ((SELECT ts FROM now_local) + make_interval(mins => $2))::time
        AND ((SELECT ts FROM now_local) + make_interval(mins => $2))::date
            >= (SELECT ts FROM now_local)::date`,
    [labTimeZone(), CLASS_SOON_MINUTES],
  );
  let sent = 0;
  for (const slot of rows) {
    const starts = String(slot.start_time).slice(0, 5);
    sent += await notify(client, [...slot.student_ids, slot.teacher_id], {
      type: 'class_soon', title: `${slot.course_name} starts at ${starts}`,
      body: 'Your class starts within the hour.',
      data: { timetable_id: slot.id, date: slot.local_date, start_time: starts },
      dedupeKey: `class_soon:${slot.id}:${slot.local_date}`,
    });
  }
  return sent;
};

export const runNotificationJob = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const admins = await adminIds(client);
    const counts = {
      overdue: await overdue(client, admins),
      due_soon: await dueSoon(client),
      class_soon: await classSoon(client),
    };
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Starts the minute timer; overlapping runs are skipped.
export const startNotificationJob = (intervalMs = 60_000) => {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const counts = await runNotificationJob();
      const total = counts.overdue + counts.due_soon + counts.class_soon;
      if (total) console.log(`  Notifications: ${JSON.stringify(counts)}`);
    } catch (error) {
      console.error('Notification job failed:', error.message);
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, intervalMs);
};
