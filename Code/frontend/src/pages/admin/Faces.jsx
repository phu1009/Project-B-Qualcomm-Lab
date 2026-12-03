import { useState, useEffect, useCallback } from 'react'
import { getFacesApi, clearFaceApi, faceImageUrl } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { formatDate } from '../../utils/format.js'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

// Registered faces. The kiosk never replaces a face, so clearing one here is how
// someone re-registers (e.g. a bad photo, or a face registered under the wrong id).
export default function Faces() {
  const addToast = useToast()
  const [faces, setFaces] = useState(null)
  const [shown, setShown] = useState(null)

  const fetchData = useCallback(
    () => getFacesApi().then((r) => setFaces(r.data)).catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    getFacesApi().then((r) => { if (active) setFaces(r.data) }).catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [addToast])

  const clear = async (userId) => {
    if (!confirm(`Clear the registered face of ${userId}? They will need to register again at the kiosk.`)) return
    try {
      await clearFaceApi(userId)
      addToast(`Face of ${userId} cleared`, 'success')
      if (shown === userId) setShown(null)
      fetchData()
    } catch (e) { addToast(e.message, 'error') }
  }

  if (faces === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Registered faces</h1>
        <p style={st.lead}>People who can check in at the attendance kiosk. Register new faces at /face/register.</p>
      </div>
      {faces.length === 0 ? <p style={st.empty}>No faces registered yet.</p> : (
        <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ ...st.tableCard, flex: '1 1 420px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ backgroundColor: '#f9fafb' }}>
                  <th style={st.th}>User</th><th style={st.th}>Role</th>
                  <th style={st.th}>Registered</th><th style={st.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {faces.map((f) => (
                  <tr key={f.user_id}>
                    <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>{f.user_id}</td>
                    <td style={st.td}>{f.role}</td>
                    <td style={st.td}>{formatDate(f.created_at)}</td>
                    <td style={st.td}>
                      <div style={st.row}>
                        <button style={st.outlineBtn} onClick={() => setShown(f.user_id)}>View</button>
                        <button style={st.dangerBtn} onClick={() => clear(f.user_id)}>Clear</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown ? (
            <div style={{ ...st.tableCard, padding: 16, width: 280 }}>
              <img
                src={faceImageUrl(shown)}
                alt={`Registered face of ${shown}`}
                style={{ width: '100%', borderRadius: 12, display: 'block' }}
              />
              <div style={{ ...st.row, justifyContent: 'space-between', marginTop: 10 }}>
                <strong>{shown}</strong>
                <button style={st.outlineBtn} onClick={() => setShown(null)}>Close</button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
