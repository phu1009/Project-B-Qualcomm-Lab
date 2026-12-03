import { useState, useEffect, useCallback } from 'react'
import { getPendingReturnsApi, verifyReturnApi, reportIssueApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { formatDate } from '../../utils/format.js'
import Pagination from '../../components/Pagination.jsx'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

// Why a return was flagged, in the admin's words.
const FLAGS = {
  unsure: 'Scan was not clear',
  wrong: 'Scan did not match the item',
  count_mismatch: 'Kit contents differ from checkout',
  scan_unavailable: 'Returned without a scan',
}

const counts = (empty, sensor, two) =>
  empty === null || empty === undefined ? '—' : `${empty} empty · ${sensor} sensor · ${two} 2xsensor`

// Returns waiting for the admin's check. Flagged ones are listed first.
export default function VerificationPanel() {
  const addToast = useToast()
  const [data, setData] = useState([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const LIMIT = 20

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getPendingReturnsApi(page, LIMIT)
      setData(res.data)
      setTotal(res.total)
    } catch (e) { addToast(e.message, 'error') }
    finally { setLoading(false) }
  }, [page, addToast])

  useEffect(() => { fetchData() }, [fetchData])

  const act = async (fn, id, message, tone) => {
    try {
      await fn(id)
      addToast(message, tone)
      fetchData()
    } catch (e) { addToast(e.message, 'error') }
  }

  if (loading && data.length === 0) return <Loading />

  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Returns to check</h1>
        <p style={st.lead}>
          Check each returned unit, then mark it fine (back to Available) or report an issue (Broken).
          Flagged returns are listed first.
        </p>
      </div>

      {data.length === 0 ? (
        <p style={st.empty}>No returns waiting.</p>
      ) : (
        <div style={st.tableCard}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#f9fafb' }}>
                <th style={st.th}>ID</th><th style={st.th}>User</th><th style={st.th}>Item</th>
                <th style={st.th}>Returned</th><th style={st.th}>Flag</th>
                <th style={st.th}>At checkout</th><th style={st.th}>At return</th>
                <th style={st.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => {
                const isKit = r.kit_type_id !== null
                const late = r.due_at && new Date(r.actual_return_date) > new Date(r.due_at)
                return (
                  <tr key={r.id} style={r.return_flag ? { backgroundColor: '#fff7ed' } : undefined}>
                    <td style={st.td}><span style={st.idBadge}>#{r.id}</span></td>
                    <td style={st.td}>{r.user_id}</td>
                    <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>
                      {r.item_name}<div style={st.muted}>Unit {r.item_unit_id}</div>
                    </td>
                    <td style={st.td}>
                      {formatDate(r.actual_return_date)}
                      {late ? <div><span style={st.badge('#fee2e2', '#991b1b')}>Late</span></div> : null}
                    </td>
                    <td style={st.td}>
                      {r.return_flag ? (
                        <>
                          <span style={st.badge('#ffedd5', '#9a3412')}>Flagged</span>
                          <div style={{ ...st.muted, marginTop: 4 }}>{FLAGS[r.return_flag] ?? r.return_flag}</div>
                        </>
                      ) : <span style={st.badge('#d1fae5', '#047857')}>OK</span>}
                    </td>
                    <td style={st.td}>
                      {isKit
                        ? counts(r.checkout_empty, r.checkout_sensor, r.checkout_two_sensor)
                        : (r.checkout_detected ?? '—')}
                    </td>
                    <td style={st.td}>
                      {isKit
                        ? counts(r.return_empty, r.return_sensor, r.return_two_sensor)
                        : (r.return_detected ?? '—')}
                    </td>
                    <td style={st.td}>
                      <div style={st.row}>
                        <button onClick={() => act(verifyReturnApi, r.id, 'Return checked: unit is Available', 'success')} style={st.okBtn}>✔ Fine</button>
                        <button onClick={() => act(reportIssueApi, r.id, 'Issue reported: unit marked Broken', 'info')} style={st.dangerBtn}>⚠ Issue</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} limit={LIMIT} total={total} onPageChange={setPage} />
    </div>
  )
}
