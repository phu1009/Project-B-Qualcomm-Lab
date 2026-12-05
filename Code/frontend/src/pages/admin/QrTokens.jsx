import { useState, useEffect, useCallback } from 'react'
import { Scanner } from '@yudiel/react-qr-scanner'
import { TbQrcode, TbCamera, TbX, TbCircleCheck } from 'react-icons/tb'
import { getItemUnitsApi, setUnitQrTokenApi, getItemsApi, getLabsApi, addItemUnitApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { fmtUnitId } from '../../utils/format.js'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

const RED = '#d02933'
const displayName = (name) => (name ?? '').replace(/-/g, ' ')

// Kits have no sticker (students pick them from a list), so only single items are listed.
const singleOnly = (rows) => rows.filter((r) => r.kit_type_id === null)

// Every unit, page by page (the API gives at most 100 at a time).
async function getAllUnits() {
  const all = []
  for (let page = 1; ; page++) {
    const res = await getItemUnitsApi(page, 100, null)
    all.push(...res.data)
    if (res.data.length < 100 || all.length >= res.total) return all
  }
}

// A new item on the Inventory page has no physical unit yet, so it has nothing to put a
// sticker on. List those items here with a button that adds their first unit.
function ItemsWithoutUnits({ items, labs, onAdded }) {
  const addToast = useToast()
  const [labFor, setLabFor] = useState({})
  const [busy, setBusy] = useState(null)
  if (items.length === 0) return null

  const add = async (item) => {
    setBusy(item.id)
    try {
      const lab_id = labFor[item.id] ?? labs[0]?.id ?? null
      const res = await addItemUnitApi({ item_id: item.id, lab_id })
      addToast(`${displayName(item.name)}: unit ${fmtUnitId(item.id, res.data.id)} added`, 'success')
      onAdded()
    } catch (e) { addToast(e.message, 'error') }
    finally { setBusy(null) }
  }

  return (
    <div style={{ ...st.tableCard, padding: 16, marginBottom: 20 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Items with no unit yet</div>
      <p style={{ ...st.muted, margin: '0 0 12px' }}>
        Add a unit for each physical board, then give it a sticker below.
      </p>
      <div style={{ display: 'grid', gap: 8 }}>
        {items.map((i) => (
          <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, minWidth: 220 }}>{displayName(i.name)}</span>
            <select
              style={{ ...st.input, width: 'auto' }}
              value={labFor[i.id] ?? labs[0]?.id ?? ''}
              onChange={(e) => setLabFor({ ...labFor, [i.id]: parseInt(e.target.value) || null })}
              aria-label={`Lab for ${i.name}`}
            >
              <option value="">No lab</option>
              {labs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button type="button" style={st.primaryBtn} disabled={busy === i.id} onClick={() => add(i)}>
              {busy === i.id ? 'Adding…' : 'Add unit'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

// Webcam scan of one unit's sticker: the first QR code read is saved for that unit.
function ScanModal({ unit, onClose, onSaved }) {
  const addToast = useToast()
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [cameraFailed, setCameraFailed] = useState(false)

  const handleScan = async (results) => {
    const raw = results?.[0]?.rawValue
    if (!raw || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await setUnitQrTokenApi(unit.id, raw.trim())
      addToast(`${displayName(unit.item_name)}: sticker ${res.data.qr_token} registered`, 'success')
      onSaved()
      onClose()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <div style={modal.backdrop} role="dialog" aria-modal="true" aria-label="Scan QR sticker">
      <div style={modal.card}>
        <div style={modal.head}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <TbQrcode size={26} color={RED} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 18 }}>Scan the sticker</div>
              <div style={{ color: '#9ca3af', fontSize: 13 }}>
                {fmtUnitId(unit.item_id, unit.id)} · {displayName(unit.item_name)}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={modal.close} aria-label="Close">
            <TbX size={20} />
          </button>
        </div>

        {cameraFailed ? (
          <p style={{ color: '#f87171', fontSize: 14, margin: 0 }}>
            The camera is not available here (it needs https or localhost). Paste the sticker link in the table instead.
          </p>
        ) : (
          <div style={modal.camera}>
            <Scanner
              onScan={(r) => void handleScan(r)}
              onError={() => setCameraFailed(true)}
              paused={busy}
              styles={{ container: { borderRadius: 0 } }}
            />
          </div>
        )}
        <p style={{ color: '#9ca3af', fontSize: 13, margin: 0 }}>
          Hold the board so its QR sticker fills the frame. It is saved as soon as it is read.
        </p>
        {busy ? <p style={{ color: '#e5e7eb', margin: 0 }}>Saving…</p> : null}
        {error ? <p style={{ color: '#f87171', margin: 0 }} role="alert">{error}</p> : null}
      </div>
    </div>
  )
}

// Register the QR sticker on each physical unit: scan it with the webcam, or paste
// the sticker's link (https://q.me-qr.com/<8 characters>) or just the 8 characters.
// The server checks it and refuses a sticker already used on another unit.
function UnitRow({ unit, onSaved, onScan }) {
  const addToast = useToast()
  const [value, setValue] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(!unit.qr_token)

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await setUnitQrTokenApi(unit.id, value.trim())
      addToast(`${fmtUnitId(unit.item_id, unit.id)}: sticker ${res.data.qr_token} registered`, 'success')
      setValue('')
      onSaved()
    } catch (e) {
      setError(e.message)
    } finally { setBusy(false) }
  }

  return (
    <tr>
      <td style={{ ...st.td, whiteSpace: 'nowrap' }}><span style={st.idBadge}>{fmtUnitId(unit.item_id, unit.id)}</span></td>
      <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>{displayName(unit.item_name)}</td>
      <td style={st.td}>{unit.lab_name ?? '—'}</td>
      <td style={st.td}>{unit.status}</td>
      <td style={st.td}>
        {unit.qr_token && !editing ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={st.badge('#e7f6ef', '#1f6b4a')}>
              <TbCircleCheck size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              {unit.qr_token}
            </span>
            <button type="button" style={st.outlineBtn} onClick={() => setEditing(true)}>Change</button>
          </div>
        ) : (
          <>
            <form onSubmit={save} style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={scanBtn} onClick={() => onScan(unit)} title="Scan with the webcam">
                <TbCamera size={16} /> Scan
              </button>
              <input
                style={st.input}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="or paste https://q.me-qr.com/xxxxxxxx"
                aria-label={`QR sticker for unit ${unit.id}`}
              />
              <button style={st.primaryBtn} disabled={busy || !value.trim()} type="submit">Save</button>
            </form>
            {error ? <div style={{ color: '#dc2626', fontSize: 13, marginTop: 6 }} role="alert">{error}</div> : null}
          </>
        )}
      </td>
    </tr>
  )
}

export default function QrTokens() {
  const addToast = useToast()
  const [units, setUnits] = useState(null)
  const [items, setItems] = useState([])
  const [labs, setLabs] = useState([])
  const [scanning, setScanning] = useState(null)

  const fetchData = useCallback(
    () => Promise.all([getAllUnits(), getItemsApi()])
      .then(([u, i]) => { setUnits(singleOnly(u)); setItems(singleOnly(i.data)) })
      .catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    Promise.all([getAllUnits(), getItemsApi()])
      .then(([u, i]) => { if (active) { setUnits(singleOnly(u)); setItems(singleOnly(i.data)) } })
      .catch((e) => addToast(e.message, 'error'))
    getLabsApi().then((r) => { if (active) setLabs(r.data) }).catch(() => {})
    return () => { active = false }
  }, [addToast])

  if (units === null) return <Loading />
  const done = units.filter((u) => u.qr_token).length
  const withoutUnits = items.filter((i) => !units.some((u) => u.item_id === i.id))
  const sorted = [...units].sort((a, b) => Number(Boolean(a.qr_token)) - Number(Boolean(b.qr_token)) || a.id - b.id)

  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>QR stickers</h1>
        <p style={st.lead}>
          Link each board's sticker to its unit: click <b>Scan</b> and hold the sticker to the webcam.
          Students then scan the same sticker in the app to borrow. Kits have no sticker: students pick them from a list.
        </p>
      </div>

      <div style={progress.wrap}>
        <div style={{ fontWeight: 700 }}>{done} of {units.length} units have a sticker</div>
        <div style={progress.track}>
          <div style={{ ...progress.bar, width: `${units.length ? (100 * done) / units.length : 0}%` }} />
        </div>
      </div>

      <ItemsWithoutUnits items={withoutUnits} labs={labs} onAdded={fetchData} />

      {units.length === 0 ? <p style={st.empty}>No units yet. Add them on the Inventory page.</p> : (
        <div style={st.tableCard}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#f9fafb' }}>
                <th style={st.th}>Unit</th><th style={st.th}>Item</th><th style={st.th}>Lab</th>
                <th style={st.th}>Status</th><th style={{ ...st.th, width: '48%' }}>Sticker</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((u) => (
                <UnitRow key={`${u.id}-${u.qr_token ?? ''}`} unit={u} onSaved={fetchData} onScan={setScanning} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {scanning ? (
        <ScanModal unit={scanning} onClose={() => setScanning(null)} onSaved={fetchData} />
      ) : null}
    </div>
  )
}

const scanBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
  borderRadius: 999, border: 'none', backgroundColor: RED, color: '#fff',
  fontWeight: 700, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap',
}

const progress = {
  wrap: { display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20, color: '#111', fontSize: 14 },
  track: { flex: 1, maxWidth: 360, height: 8, borderRadius: 999, backgroundColor: '#f3f4f6', overflow: 'hidden' },
  bar: { height: '100%', backgroundColor: RED, borderRadius: 999, transition: 'width .3s' },
}

const modal = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)', padding: 16,
  },
  card: {
    width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 16,
    padding: 24, borderRadius: 24, backgroundColor: '#0e0e12', color: '#fff',
  },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  close: {
    border: '1px solid #3f3f46', background: 'transparent', color: '#fff', borderRadius: 10,
    width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
  },
  camera: { borderRadius: 18, overflow: 'hidden', border: `3px solid ${RED}` },
}
