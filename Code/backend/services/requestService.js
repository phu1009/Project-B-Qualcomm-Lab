// Lab-usage and out-of-schedule borrow requests, and their approvals.
//
//   requester  kind / type                  must approve                     also told
//   student    lab_usage                    chosen free teacher AND admin
//   student    borrow personal              admin   (YouTube link + PDF)
//   student    borrow coursework            that class's teacher AND admin
//   student    borrow extracurricular       admin                            chosen teacher
//   teacher    lab_usage / borrow teacher   admin
//
// Denying needs a reason and ends the request. When every step is approved, a
// borrow_permissions window (item or lab, start..end) is created and the
// requester is notified; makeReservation then accepts borrows inside it.
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { labTimeZone } from './borrowRules.js';
import { listTeachers } from './people.js';
import { adminIds, formatLabTime, notify } from './notifications.js';

const MAX_WINDOW_DAYS = 14;
const MAX_LEAD_DAYS = 60;
const STUDENT_BORROW_TYPES = new Set(['personal', 'coursework', 'extracurricular']);
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const positiveId = (value, label) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError(`${label} must be a positive integer`, 400);
  return id;
};

const parseTime = (value, label) => {
  const date = new Date(value);
  if (typeof value !== 'string' || Number.isNaN(date.getTime()))
    throw new AppError(`${label} must be an ISO date-time`, 400);
  return date;
};

// The demo video: an https YouTube link. Only checked, never fetched.
export const parseYoutubeUrl = (value) => {
  let url;
  try { url = new URL(String(value).trim()); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase()))
    throw new AppError('The demo video must be an https YouTube link (youtube.com or youtu.be)', 400);
  return url.toString();
};

const parseWindow = (starts_at, ends_at) => {
  const starts = parseTime(starts_at, 'starts_at');
  const ends = parseTime(ends_at, 'ends_at');
  const now = Date.now();
  if (ends <= starts) throw new AppError('The end must be after the start', 400);
  if (ends.getTime() <= now) throw new AppError('The requested time is already over', 400);
  if (ends - starts > MAX_WINDOW_DAYS * 86_400_000)
    throw new AppError(`A request can cover at most ${MAX_WINDOW_DAYS} days`, 400);
  if (starts.getTime() - now > MAX_LEAD_DAYS * 86_400_000)
    throw new AppError(`A request can start at most ${MAX_LEAD_DAYS} days ahead`, 400);
  return { starts, ends };
};

// ── Free teachers ────────────────────────────────────────────────────────────
// Every teacher (directory or admin-made), with busy = a class slot overlaps
// [starts, ends) in lab time, and has_account = has logged in (or was made by the admin).
const teacherAvailability = async (db, starts, ends) => {
  const { rows } = await db.query(
    `WITH days AS (
       SELECT d::date AS day
         FROM generate_series(($1::timestamptz AT TIME ZONE $3)::date,
                              ($2::timestamptz AT TIME ZONE $3)::date, INTERVAL '1 day') d
     )
     SELECT DISTINCT t.teacher_id
       FROM timetable t
       JOIN days ON EXTRACT(DOW FROM days.day) = t.day_of_week
      WHERE t.teacher_id IS NOT NULL
        AND ((days.day + t.start_time) AT TIME ZONE $3) < $2::timestamptz
        AND ((days.day + t.end_time)   AT TIME ZONE $3) > $1::timestamptz`,
    [starts, ends, labTimeZone()],
  );
  const busy = new Set(rows.map((row) => row.teacher_id));
  const teachers = await listTeachers(db);
  const { rows: accounts } = await db.query(
    'SELECT id FROM users WHERE id = ANY($1::varchar[])', [teachers.map((t) => t.id)],
  );
  const hasAccount = new Set(accounts.map((row) => row.id));
  // A teacher who has never logged in cannot approve yet.
  return teachers.map((t) => ({ id: t.id, has_account: hasAccount.has(t.id), busy: busy.has(t.id) }));
};

export const findFreeTeachers = async (db, starts, ends) =>
  (await teacherAvailability(db, starts, ends)).filter((t) => !t.busy);

// For the form: free teachers first, then busy ones (shown greyed out with the reason).
export const listFreeTeachers = async ({ starts_at, ends_at }) => {
  const { starts, ends } = parseWindow(starts_at, ends_at);
  const all = await teacherAvailability(pool, starts, ends);
  return [...all.filter((t) => !t.busy), ...all.filter((t) => t.busy)];
};

// ── Creating ─────────────────────────────────────────────────────────────────
const requireRow = async (db, sql, params, message) => {
  const { rows } = await db.query(sql, params);
  if (!rows[0]) throw new AppError(message, 400);
  return rows[0];
};

const claimAttachment = async (db, attachmentId, userId) => {
  if (typeof attachmentId !== 'string' || !UUID.test(attachmentId))
    throw new AppError('Attach the literature review as a PDF (attachment_id from the upload)', 400);
  return requireRow(db,
    `SELECT id FROM request_attachments
      WHERE id = $1 AND uploader_id = $2 AND request_id IS NULL FOR UPDATE`,
    [attachmentId, userId],
    'That PDF was not found, belongs to someone else, or is already used by another request');
};

// Works out approval steps (and who else to tell) for a validated request.
const planRequest = async (db, user, body, starts, ends) => {
  const kind = body.kind;
  const role = user.role;
  const plan = {
    kind, borrowType: null, itemId: null, labId: null, timetableId: null,
    chosenTeacherId: null, videoUrl: null, attachmentId: null,
    steps: [], fyi: [],
  };

  if (kind === 'lab_usage') {
    plan.labId = positiveId(body.lab_id, 'lab_id');
    await requireRow(db, 'SELECT id FROM labs WHERE id = $1', [plan.labId], 'Unknown lab');
    if (role === 'student') {
      const teacherId = String(body.chosen_teacher_id ?? '');
      const free = await findFreeTeachers(db, starts, ends);
      const pick = free.find((t) => t.id === teacherId);
      if (!pick) throw new AppError('That teacher has a class at that time (or is unknown); pick a free one', 400);
      if (!pick.has_account)
        throw new AppError('That teacher has not logged in yet, so cannot approve; pick another', 400);
      plan.chosenTeacherId = teacherId;
      plan.steps.push({ role: 'teacher', approverId: teacherId });
    }
    plan.steps.push({ role: 'admin', approverId: null });
    return plan;
  }

  if (kind !== 'borrow') throw new AppError("kind must be 'lab_usage' or 'borrow'", 400);
  plan.itemId = positiveId(body.item_id, 'item_id');
  await requireRow(db, 'SELECT id FROM items WHERE id = $1', [plan.itemId], 'Unknown item');

  if (role === 'teacher') {
    plan.borrowType = 'teacher';
    plan.steps.push({ role: 'admin', approverId: null });
    return plan;
  }

  plan.borrowType = body.borrow_type;
  if (!STUDENT_BORROW_TYPES.has(plan.borrowType))
    throw new AppError("borrow_type must be 'personal', 'coursework' or 'extracurricular'", 400);

  if (plan.borrowType === 'personal') {
    plan.videoUrl = parseYoutubeUrl(body.video_url);
    plan.attachmentId = (await claimAttachment(db, body.attachment_id, user.id)).id;
  } else if (plan.borrowType === 'coursework') {
    plan.timetableId = positiveId(body.timetable_id, 'timetable_id');
    const cls = await requireRow(db,
      `SELECT t.teacher_id FROM timetable t
        WHERE t.id = $1
          AND EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = t.id AND tu.user_id = $2)`,
      [plan.timetableId, user.id], 'Pick one of your own classes');
    if (!cls.teacher_id) throw new AppError('That class has no teacher to approve it', 400);
    const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1', [cls.teacher_id]);
    if (!rows[0]) throw new AppError("That class's teacher has not logged in yet, so cannot approve", 400);
    plan.steps.push({ role: 'teacher', approverId: cls.teacher_id });
  } else {
    const teacherId = String(body.chosen_teacher_id ?? '');
    if (!(await listTeachers(db)).some((t) => t.id === teacherId))
      throw new AppError('Pick the teacher supervising the activity', 400);
    plan.chosenTeacherId = teacherId;
    plan.fyi.push(teacherId);
  }
  plan.steps.push({ role: 'admin', approverId: null });
  return plan;
};

const describe = async (db, request) => {
  if (request.kind === 'lab_usage') {
    const { rows } = await db.query('SELECT name FROM labs WHERE id = $1', [request.lab_id]);
    return `use ${rows[0]?.name ?? 'the lab'}`;
  }
  const { rows } = await db.query('SELECT name FROM items WHERE id = $1', [request.item_id]);
  return `borrow ${rows[0]?.name ?? 'an item'}`;
};

export const createRequest = async (user, body = {}) => {
  if (user.role !== 'student' && user.role !== 'teacher')
    throw new AppError('Only students and teachers make requests', 403);
  const { starts, ends } = parseWindow(body.starts_at, body.ends_at);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) || null : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const plan = await planRequest(client, user, body, starts, ends);
    const { rows } = await client.query(
      `INSERT INTO requests (requester_id, requester_role, kind, borrow_type, item_id, lab_id,
         timetable_id, chosen_teacher_id, starts_at, ends_at, note, video_url, attachment_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [user.id, user.role, plan.kind, plan.borrowType, plan.itemId, plan.labId,
        plan.timetableId, plan.chosenTeacherId, starts, ends, note, plan.videoUrl, plan.attachmentId],
    );
    const request = rows[0];
    if (plan.attachmentId)
      await client.query('UPDATE request_attachments SET request_id = $1 WHERE id = $2', [request.id, plan.attachmentId]);
    for (const step of plan.steps) {
      await client.query(
        'INSERT INTO request_approvals (request_id, approver_role, approver_id) VALUES ($1, $2, $3)',
        [request.id, step.role, step.approverId],
      );
    }

    const what = await describe(client, request);
    const when = `${formatLabTime(starts)} – ${formatLabTime(ends)}`;
    const data = { request_id: request.id };
    const teacherSteps = plan.steps.filter((s) => s.role === 'teacher').map((s) => s.approverId);
    await notify(client, teacherSteps, {
      type: 'new_request', title: `${user.id} asks to ${what}`, body: `${when}. Your approval is needed.`, data,
    });
    await notify(client, plan.fyi, {
      type: 'new_request', title: `${user.id} plans to ${what} for an activity you supervise`,
      body: `${when}. No action needed; the lab admin decides.`, data: { ...data, fyi: true },
    });
    await notify(client, await adminIds(client), {
      type: 'new_request', title: `New request: ${user.id} asks to ${what}`, body: when, data,
    });
    await client.query('COMMIT');
    return getRequestDetail(user, request.id);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// ── Reading ──────────────────────────────────────────────────────────────────
const REQUEST_COLUMNS = `
  r.id, r.requester_id, r.requester_role, r.kind, r.borrow_type, r.item_id, i.name AS item_name,
  r.lab_id, l.name AS lab_name, r.timetable_id, c.name AS course_name, r.chosen_teacher_id,
  r.starts_at, r.ends_at, r.note, r.video_url, r.attachment_id, a.original_name AS attachment_name,
  a.size_bytes AS attachment_size, r.status, r.permission_id, r.decided_at, r.created_at,
  COALESCE((SELECT json_agg(json_build_object(
              'role', ra.approver_role, 'approver_id', ra.approver_id, 'status', ra.status,
              'reason', ra.reason, 'decided_by', ra.decided_by, 'decided_at', ra.decided_at)
            ORDER BY ra.id)
            FROM request_approvals ra WHERE ra.request_id = r.id), '[]') AS approvals`;
const REQUEST_FROM = `
  FROM requests r
  LEFT JOIN items i ON i.id = r.item_id
  LEFT JOIN labs l ON l.id = r.lab_id
  LEFT JOIN timetable t ON t.id = r.timetable_id
  LEFT JOIN courses c ON c.id = t.course_id
  LEFT JOIN request_attachments a ON a.id = r.attachment_id`;

const canSee = async (db, user, requestId) => {
  if (user.role === 'admin') return true;
  const { rows } = await db.query(
    `SELECT 1 FROM requests r
      WHERE r.id = $1 AND (r.requester_id = $2 OR r.chosen_teacher_id = $2
            OR EXISTS (SELECT 1 FROM request_approvals ra
                        WHERE ra.request_id = r.id AND ra.approver_id = $2))`,
    [requestId, user.id],
  );
  return Boolean(rows[0]);
};

export const getRequestDetail = async (user, id) => {
  const requestId = positiveId(id, 'request id');
  if (!(await canSee(pool, user, requestId))) throw new AppError('Request not found', 404);
  const { rows } = await pool.query(`SELECT ${REQUEST_COLUMNS} ${REQUEST_FROM} WHERE r.id = $1`, [requestId]);
  if (!rows[0]) throw new AppError('Request not found', 404);
  return rows[0];
};

export const listMyRequests = async (user, { limit, offset }) => {
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT ${REQUEST_COLUMNS} ${REQUEST_FROM} WHERE r.requester_id = $1
        ORDER BY r.created_at DESC, r.id DESC LIMIT $2 OFFSET $3`,
      [user.id, limit, offset]),
    pool.query('SELECT COUNT(*)::int AS n FROM requests WHERE requester_id = $1', [user.id]),
  ]);
  return { data: rows.rows, total: count.rows[0].n };
};

// Requests waiting for this user's decision (a teacher's own steps; any admin step).
export const listToApprove = async (user, { limit, offset }) => {
  const where = user.role === 'admin'
    ? "ra.approver_role = 'admin'"
    : "ra.approver_role = 'teacher' AND ra.approver_id = $3";
  const params = user.role === 'admin' ? [limit, offset] : [limit, offset, user.id];
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT ${REQUEST_COLUMNS} ${REQUEST_FROM}
         JOIN request_approvals ra ON ra.request_id = r.id AND ra.status = 'pending'
        WHERE r.status = 'pending' AND ${where}
        ORDER BY r.starts_at, r.id LIMIT $1 OFFSET $2`, params),
    pool.query(
      `SELECT COUNT(*)::int AS n FROM requests r
         JOIN request_approvals ra ON ra.request_id = r.id AND ra.status = 'pending'
        WHERE r.status = 'pending' AND ${where.replace('$3', '$1')}`,
      user.role === 'admin' ? [] : [user.id]),
  ]);
  return { data: rows.rows, total: count.rows[0].n };
};

// ── Deciding ─────────────────────────────────────────────────────────────────
export const decideRequest = async (user, id, { decision, reason } = {}) => {
  const requestId = positiveId(id, 'request id');
  if (decision !== 'approve' && decision !== 'deny')
    throw new AppError("decision must be 'approve' or 'deny'", 400);
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (decision === 'deny' && !why) throw new AppError('Give a reason when denying a request', 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM requests WHERE id = $1 FOR UPDATE', [requestId]);
    const request = rows[0];
    if (!request) throw new AppError('Request not found', 404);
    if (request.status !== 'pending') throw new AppError(`This request is already ${request.status}`, 409);

    const stepSql = user.role === 'admin'
      ? "SELECT * FROM request_approvals WHERE request_id = $1 AND approver_role = 'admin' FOR UPDATE"
      : "SELECT * FROM request_approvals WHERE request_id = $1 AND approver_role = 'teacher' AND approver_id = $2 FOR UPDATE";
    const { rows: steps } = await client.query(stepSql, user.role === 'admin' ? [requestId] : [requestId, user.id]);
    const step = steps[0];
    if (!step) throw new AppError('You are not an approver of this request', 403);
    if (step.status !== 'pending') throw new AppError('You already decided this request', 409);

    await client.query(
      `UPDATE request_approvals SET status = $2, reason = $3, decided_by = $4, decided_at = NOW()
        WHERE id = $1`,
      [step.id, decision === 'approve' ? 'approved' : 'denied', why || null, user.id],
    );

    const what = await describe(client, request);
    const data = { request_id: request.id };
    if (decision === 'deny') {
      await client.query("UPDATE requests SET status = 'denied', decided_at = NOW() WHERE id = $1", [requestId]);
      await notify(client, [request.requester_id], {
        type: 'request_denied', title: `Your request to ${what} was denied`,
        body: `${user.id}: ${why}`, data: { ...data, reason: why },
      });
    } else {
      const { rows: left } = await client.query(
        "SELECT COUNT(*)::int AS n FROM request_approvals WHERE request_id = $1 AND status <> 'approved'",
        [requestId],
      );
      if (left[0].n === 0) {
        if (new Date(request.ends_at).getTime() <= Date.now())
          throw new AppError('The requested time is already over; deny it instead', 409);
        const { rows: perm } = await client.query(
          `INSERT INTO borrow_permissions (user_id, starts_at, ends_at, item_id, lab_id, reason, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [request.requester_id, request.starts_at, request.ends_at, request.item_id, request.lab_id,
            `request #${request.id}`, user.id],
        );
        await client.query(
          "UPDATE requests SET status = 'approved', decided_at = NOW(), permission_id = $2 WHERE id = $1",
          [requestId, perm[0].id],
        );
        await notify(client, [request.requester_id], {
          type: 'request_approved', title: `Your request to ${what} was approved`,
          body: `${formatLabTime(request.starts_at)} – ${formatLabTime(request.ends_at)}.`,
          data: { ...data, permission_id: perm[0].id },
        });
      }
    }
    await client.query('COMMIT');
    return getRequestDetail(user, requestId);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const cancelRequest = async (user, id) => {
  const requestId = positiveId(id, 'request id');
  const { rows } = await pool.query(
    `UPDATE requests SET status = 'cancelled', decided_at = NOW()
      WHERE id = $1 AND requester_id = $2 AND status = 'pending' RETURNING id`,
    [requestId, user.id],
  );
  if (!rows[0]) throw new AppError('No pending request of yours with that id', 404);
  return getRequestDetail(user, requestId);
};

// What the request form needs: labs, items, and the student's own classes.
export const requestOptions = async (user) => {
  const [labs, items, classes] = await Promise.all([
    pool.query('SELECT id, name FROM labs ORDER BY name'),
    pool.query('SELECT id, name, kit_type_id FROM items ORDER BY name'),
    pool.query(
      `SELECT t.id, c.name AS course_name, t.day_of_week, t.start_time, t.end_time, t.teacher_id
         FROM timetable t JOIN courses c ON c.id = t.course_id
        WHERE EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = t.id AND tu.user_id = $1)
        ORDER BY t.day_of_week, t.start_time`, [user.id]),
  ]);
  return { labs: labs.rows, items: items.rows, classes: classes.rows, teachers: await listTeachers() };
};

export const attachmentForDownload = async (user, requestId) => {
  const detail = await getRequestDetail(user, requestId); // enforces who may see it
  if (!detail.attachment_id) throw new AppError('This request has no attachment', 404);
  return { id: detail.attachment_id, name: detail.attachment_name || `request-${detail.id}.pdf` };
};
