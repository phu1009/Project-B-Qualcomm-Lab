import { useState, useEffect, useCallback } from 'react'
import { getNotificationsApi, markNotificationReadApi, markAllNotificationsReadApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { formatDate } from '../../utils/format.js'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

const KIND = {
  admin_borrowed: ['Borrowed', '#e0f2fe', '#075985'],
  admin_overdue: ['Overdue', '#fee2e2', '#991b1b'],
  return_check: ['Return to check', '#fef3c7', '#92400e'],
  new_request: ['Request', '#ede9fe', '#5b21b6'],
  face_alert: ['Face check', '#ffedd5', '#9a3412'],
}

// The admin's in-app notifications; opening one marks it read.
export default function Notifications() {
  const addToast = useToast()
  const [items, setItems] = useState(null)
  const [unread, setUnread] = useState(0)

  const show = useCallback((res) => {
    setItems(res.data)
    setUnread(res.unread)
    window.dispatchEvent(new Event('notifications-changed')) // refresh the navbar badge
  }, [])
  const fetchData = useCallback(
    () => getNotificationsApi().then(show).catch((e) => addToast(e.message, 'error')),
    [addToast, show],
  )

  useEffect(() => {
    let active = true
    getNotificationsApi().then((r) => { if (active) show(r) }).catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [addToast, show])

  const markRead = async (n) => {
    if (n.read_at) return
    try { await markNotificationReadApi(n.id); fetchData() } catch (e) { addToast(e.message, 'error') }
  }
  const markAll = async () => {
    try { await markAllNotificationsReadApi(); fetchData() } catch (e) { addToast(e.message, 'error') }
  }

  if (items === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={{ ...st.header, ...st.row, justifyContent: 'space-between' }}>
        <div>
          <h1 style={st.h1}>Notifications</h1>
          <p style={st.lead}>Borrowing, overdue items, returns to check, new requests and face-check alerts.</p>
        </div>
        {unread > 0 ? <button style={st.outlineBtn} onClick={markAll}>Mark all {unread} read</button> : null}
      </div>
      {items.length === 0 ? <p style={st.empty}>No notifications yet.</p> : (
        <div style={{ display: 'grid', gap: 10, maxWidth: 820 }}>
          {items.map((n) => {
            const [label, bg, color] = KIND[n.type] ?? ['Info', '#f3f4f6', '#374151']
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => markRead(n)}
                style={{
                  ...st.tableCard, textAlign: 'left', padding: '14px 18px', cursor: n.read_at ? 'default' : 'pointer',
                  borderLeft: n.read_at ? '1px solid #e5e7eb' : '4px solid #2563eb', font: 'inherit',
                }}
                aria-label={`${n.read_at ? '' : 'Unread. '}${n.title}`}
              >
                <div style={{ ...st.row, justifyContent: 'space-between' }}>
                  <span style={st.badge(bg, color)}>{label}</span>
                  <span style={st.muted}>{formatDate(n.created_at)}</span>
                </div>
                <div style={{ fontWeight: n.read_at ? 500 : 700, marginTop: 6, color: '#111' }}>{n.title}</div>
                {n.body ? <div style={{ ...st.muted, marginTop: 2 }}>{n.body}</div> : null}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
