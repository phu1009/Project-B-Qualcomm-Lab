import { useState, useEffect, useCallback } from 'react'
import { getPendingReturnsApi, verifyReturnApi, reportIssueApi, returnPhotoUrl, checkoutPhotoUrl } from '../../api/admin.api.js'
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

// Photos taken while the borrower scanned the item to return it: the confirmed scans'
// frames, or, when there were none (e.g. the item model was down), the last frame seen.
const shownPhotos = (photos = []) => {
  const official = photos.filter((p) => p.kind === 'official')
  return official.length ? official : photos.slice(0, 1)
}

const thumbButton = {
  padding: 0, border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', cursor: 'zoom-in', background: '#f3f4f6',
}
const thumbImage = { display: 'block', width: 72, height: 54, objectFit: 'cover' }
const groupLabel = { fontSize: 11, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', marginBottom: 4 }

// The borrow scan's photo, then the return photos: click any to compare them side by side.
function Photos({ checkout, photos, onOpen }) {
  const shown = shownPhotos(photos)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <div>
        <div style={groupLabel}>Borrow</div>
        {checkout ? (
          <button type="button" style={thumbButton} title={`Taken ${formatDate(checkout.taken_at)}`}
            onClick={() => onOpen({ checkout, ret: shown[0] ?? null })}>
            <img src={checkoutPhotoUrl(checkout.kind, checkout.scan_id)} alt="Borrow scan" style={thumbImage} />
          </button>
        ) : <span style={st.muted}>No photo</span>}
      </div>
      <div style={{ color: '#9ca3af', paddingTop: 30 }} aria-hidden="true">→</div>
      <div>
        <div style={groupLabel}>Return</div>
        {shown.length === 0 ? <span style={st.muted}>No photo</span> : (
          <div style={{ display: 'flex', gap: 6 }}>
            {shown.map((p) => (
              <button key={p.id} type="button" style={thumbButton} title={`Taken ${formatDate(p.taken_at)}`}
                onClick={() => onOpen({ checkout, ret: p })}>
                <img src={returnPhotoUrl(p.id)} alt="Return scan" style={thumbImage} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// One side of the comparison: a photo, or why there is none.
function ComparePane({ title, src, caption }) {
  return (
    <figure style={{ margin: 0, flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
      <figcaption style={{ color: '#fff', fontWeight: 700, fontSize: 15 }}>{title}</figcaption>
      {src
        ? <img src={src} alt={title} style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 12, objectFit: 'contain' }} />
        : <div style={{ color: '#9ca3af', padding: '80px 0' }}>No photo</div>}
      <span style={{ color: '#e5e7eb', fontSize: 13 }}>{caption}</span>
    </figure>
  )
}

// Returns waiting for the admin's check. Flagged ones are listed first.
export default function VerificationPanel() {
  const addToast = useToast()
  const [data, setData] = useState([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [openPhoto, setOpenPhoto] = useState(null)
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
        <div style={{ ...st.tableCard, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#f9fafb' }}>
                <th style={st.th}>ID</th><th style={st.th}>User</th><th style={st.th}>Item</th>
                <th style={st.th}>Returned</th><th style={st.th}>Flag</th>
                <th style={st.th}>At checkout</th><th style={st.th}>At return</th>
                <th style={st.th}>Photos</th>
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
                    <td style={st.td}><Photos checkout={r.checkout_photo} photos={r.return_photos} onOpen={setOpenPhoto} /></td>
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

      {openPhoto ? (
        <div
          role="dialog" aria-modal="true" aria-label="Borrow and return photos" onClick={() => setOpenPhoto(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 50, backgroundColor: 'rgba(0,0,0,0.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, cursor: 'zoom-out' }}
        >
          <div style={{ display: 'flex', gap: 24, width: '100%', maxWidth: 1400, alignItems: 'flex-start' }}>
            <ComparePane
              title="At borrow"
              src={openPhoto.checkout ? checkoutPhotoUrl(openPhoto.checkout.kind, openPhoto.checkout.scan_id) : null}
              caption={openPhoto.checkout ? `Borrow scan · ${formatDate(openPhoto.checkout.taken_at)}` : 'No borrow photo (borrowed before photos were kept)'}
            />
            <ComparePane
              title="At return"
              src={openPhoto.ret ? returnPhotoUrl(openPhoto.ret.id) : null}
              caption={openPhoto.ret
                ? `${openPhoto.ret.kind === 'official' ? 'Return scan' : 'Last frame before returning'} · ${formatDate(openPhoto.ret.taken_at)}`
                : 'No return photo'}
            />
          </div>
          <span style={{ color: '#9ca3af', fontSize: 13 }}>Click anywhere to close</span>
        </div>
      ) : null}
    </div>
  )
}
