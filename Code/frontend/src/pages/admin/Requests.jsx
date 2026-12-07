import { useState, useEffect, useCallback } from 'react'
import { getRequestsToApproveApi, decideRequestApi, requestAttachmentUrl } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { formatDate } from '../../utils/format.js'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

const TYPES = {
  personal: 'Personal project', coursework: 'Coursework', extracurricular: 'Extracurricular', teacher: 'Teacher',
}

const what = (r) => (r.kind === 'lab_usage'
  ? `Use ${r.lab_name ?? 'the lab'}`
  : `Borrow ${r.item_name ?? 'an item'}`)

function RequestCard({ request, onDone }) {
  const addToast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const decide = async (decision) => {
    if (decision === 'deny' && !reason.trim()) {
      addToast('Write a reason before denying', 'error')
      return
    }
    setBusy(true)
    try {
      const updated = await decideRequestApi(request.id, decision, reason.trim() || undefined)
      addToast(
        decision === 'deny' ? 'Request denied'
          : updated.data.status === 'approved' ? 'Request approved; the permission is active'
            : 'Approved; still waiting for the teacher',
        decision === 'deny' ? 'info' : 'success',
      )
      onDone()
    } catch (e) { addToast(e.message, 'error') }
    finally { setBusy(false) }
  }

  const teacherStep = request.approvals.find((a) => a.role === 'teacher')
  return (
    <div style={{ ...st.tableCard, padding: '20px 24px', display: 'grid', gap: 8 }}>
      <div style={{ ...st.row, justifyContent: 'space-between' }}>
        <strong style={{ fontSize: 16 }}>{what(request)}</strong>
        <span style={st.idBadge}>#{request.id}</span>
      </div>
      <div style={st.muted}>
        {request.requester_id} ({request.requester_role})
        {request.borrow_type ? ` · ${TYPES[request.borrow_type]}` : ''}
        {request.course_name ? ` · ${request.course_name}` : ''}
      </div>
      <div>{formatDate(request.starts_at)} → {formatDate(request.ends_at)}</div>
      {request.chosen_teacher_id && !teacherStep
        ? <div style={st.muted}>Supervising teacher (informed): {request.chosen_teacher_id}</div> : null}
      {teacherStep
        ? <div style={st.muted}>Teacher {teacherStep.approver_id}: {teacherStep.status}</div> : null}
      {request.note ? <div>Note: {request.note}</div> : null}
      <div style={st.row}>
        {request.video_url ? (
          // Shown as a plain link, opened by the admin's own browser; the server never fetches it.
          <a href={request.video_url} target="_blank" rel="noopener noreferrer">Demo video</a>
        ) : null}
        {request.attachment_id ? (
          <a href={requestAttachmentUrl(request.id)} rel="noopener noreferrer">
            Literature review (PDF{request.attachment_name ? `: ${request.attachment_name}` : ''})
          </a>
        ) : null}
      </div>
      {request.video_url ? (
        <div style={st.muted}>If the video does not open, ask the student to make it public or unlisted.</div>
      ) : null}
      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (required to deny, shown to the requester)"
        rows={2}
        style={{ ...st.input, resize: 'vertical' }}
      />
      <div style={st.row}>
        <button style={st.okBtn} disabled={busy} onClick={() => decide('approve')}>Approve</button>
        <button style={st.dangerBtn} disabled={busy} onClick={() => decide('deny')}>Deny</button>
      </div>
    </div>
  )
}

// Requests waiting for the admin's decision. Approval creates the requester's
// time-window permission once every required approver has approved.
export default function Requests() {
  const addToast = useToast()
  const [data, setData] = useState(null)

  const fetchData = useCallback(
    () => getRequestsToApproveApi().then((r) => setData(r.data)).catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    getRequestsToApproveApi().then((r) => { if (active) setData(r.data) }).catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [addToast])

  if (data === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Requests</h1>
        <p style={st.lead}>Lab use and out-of-schedule borrowing waiting for your decision.</p>
      </div>
      {data.length === 0 ? <p style={st.empty}>Nothing waiting.</p> : (
        <div style={{ display: 'grid', gap: 16, maxWidth: 760 }}>
          {data.map((r) => <RequestCard key={r.id} request={r} onDone={fetchData} />)}
        </div>
      )}
    </div>
  )
}
