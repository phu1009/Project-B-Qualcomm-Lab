import { useState, useEffect, useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getAccountsApi, createAccountApi, resetAccountPasswordApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { formatDate } from '../../utils/format.js'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'

// Student and teacher accounts. A new student or teacher gets an account here:
// the admin types the ID and a password, and they log in to the app with them
// straight away (no need to edit the database by hand). A new teacher has every
// teacher function: pick them as a class teacher on the Classes page, and
// students can choose them as approver or supervising teacher in requests.

const ROLES = {
  student: { title: 'Students', one: 'Student', placeholder: 'e.g. SWH00123' },
  teacher: { title: 'Teachers', one: 'Teacher', placeholder: 'e.g. GV0042' },
}

const ID_PATTERN = /^[A-Za-z0-9._-]{3,32}$/
const MIN_PASSWORD = 4

// 8 easy-to-read characters (no 0/O, 1/l/I).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
const generatePassword = () => {
  const bytes = new Uint32Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

const label = { display: 'block', fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 6 }
const card = { ...st.tableCard, padding: 24, marginBottom: 28 }
const redBtn = { ...st.primaryBtn, backgroundColor: '#dc2626', borderColor: '#dc2626', padding: '10px 22px', fontSize: 14 }

function CopyButton({ text }) {
  const addToast = useToast()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      addToast('Copied', 'success')
    } catch { addToast('Copy is not available here: select the text instead', 'error') }
  }
  return <button type="button" style={st.outlineBtn} onClick={copy}>Copy</button>
}

export default function Accounts() {
  const addToast = useToast()
  const [params, setParams] = useSearchParams()
  const role = params.get('role') === 'teacher' ? 'teacher' : 'student'
  const R = ROLES[role]
  const [accounts, setAccounts] = useState({ role: null, rows: null })
  const students = accounts.role === role ? accounts.rows : null
  const [form, setForm] = useState({ id: '', password: generatePassword() })
  const [showPassword, setShowPassword] = useState(true)
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState(null)
  const [resetting, setResetting] = useState(null) // { id, password }
  const [search, setSearch] = useState('')

  const load = useCallback(
    () => getAccountsApi(role).then((r) => setAccounts({ role, rows: r.data })).catch((e) => addToast(e.message, 'error')),
    [addToast, role],
  )

  useEffect(() => {
    let active = true
    getAccountsApi(role)
      .then((r) => { if (active) setAccounts({ role, rows: r.data }) })
      .catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [addToast, role])

  const switchRole = (next) => {
    if (next === role) return
    setParams(next === 'teacher' ? { role: 'teacher' } : {})
    setCreated(null)
    setResetting(null)
    setSearch('')
    setForm({ id: '', password: generatePassword() })
  }

  const idTrimmed = form.id.trim()
  const idError = idTrimmed && !ID_PATTERN.test(idTrimmed)
    ? '3-32 characters: letters, digits, dot, dash or underscore' : null
  const passwordError = form.password && form.password.length < MIN_PASSWORD
    ? `At least ${MIN_PASSWORD} characters` : null
  const canCreate = idTrimmed && form.password && !idError && !passwordError && !saving

  const create = async (e) => {
    e.preventDefault()
    if (!canCreate) return
    setSaving(true)
    try {
      const res = await createAccountApi({ id: idTrimmed, password: form.password, role })
      setCreated({ id: res.data.id, password: form.password })
      addToast(`Account ${res.data.id} created`, 'success')
      setForm({ id: '', password: generatePassword() })
      load()
    } catch (err) { addToast(err.message, 'error') } finally { setSaving(false) }
  }

  const saveReset = async () => {
    if (!resetting || resetting.password.length < MIN_PASSWORD) {
      addToast(`Password must be at least ${MIN_PASSWORD} characters`, 'error')
      return
    }
    try {
      await resetAccountPasswordApi(resetting.id, resetting.password, role)
      setCreated({ id: resetting.id, password: resetting.password, reset: true })
      addToast(`Password of ${resetting.id} updated`, 'success')
      setResetting(null)
      load()
    } catch (err) { addToast(err.message, 'error') }
  }

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (students ?? []).filter((s) => !q || s.id.toLowerCase().includes(q))
  }, [students, search])

  const tab = (key) => ({
    padding: '10px 22px', borderRadius: 999, fontWeight: 700, fontSize: 14, cursor: 'pointer',
    border: '1.5px solid ' + (key === role ? '#111827' : '#e5e7eb'),
    backgroundColor: key === role ? '#111827' : '#fff', color: key === role ? '#fff' : '#374151',
  })

  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Accounts</h1>
        <p style={st.lead}>
          Create an account for a new student or teacher. They log in to the app with this ID and password straight away.
        </p>
      </div>

      <div style={{ ...st.row, gap: 10, marginBottom: 20 }} role="tablist">
        {Object.entries(ROLES).map(([key, r]) => (
          <button key={key} role="tab" aria-selected={key === role} style={tab(key)} onClick={() => switchRole(key)}>
            {r.title}
          </button>
        ))}
      </div>

      {students === null ? <Loading /> : <>

      <form style={card} onSubmit={create}>
        <h2 style={{ margin: '0 0 16px', fontSize: 18, fontWeight: 800, color: '#111' }}>New {R.one.toLowerCase()} account</h2>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 220px' }}>
            <label style={label} htmlFor="account-id">{R.one} ID</label>
            <input
              id="account-id"
              style={st.input}
              placeholder={R.placeholder}
              autoComplete="off"
              value={form.id}
              onChange={(e) => setForm((f) => ({ ...f, id: e.target.value }))}
            />
            {idError ? <div style={{ ...st.muted, color: '#dc2626', marginTop: 6 }}>{idError}</div> : null}
          </div>
          <div style={{ flex: '1 1 260px' }}>
            <label style={label} htmlFor="account-password">Password</label>
            <div style={st.row}>
              <input
                id="account-password"
                style={{ ...st.input, flex: 1, width: 'auto', fontFamily: showPassword ? 'monospace' : undefined }}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
              <button type="button" style={st.outlineBtn} onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
              <button type="button" style={st.outlineBtn} onClick={() => setForm((f) => ({ ...f, password: generatePassword() }))}>
                Generate
              </button>
            </div>
            {passwordError ? <div style={{ ...st.muted, color: '#dc2626', marginTop: 6 }}>{passwordError}</div> : null}
          </div>
          <div style={{ paddingTop: 25 }}>
            <button type="submit" style={{ ...redBtn, opacity: canCreate ? 1 : 0.5 }} disabled={!canCreate}>
              {saving ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </div>

        {created ? (
          <div style={{
            marginTop: 20, padding: 16, borderRadius: 12, backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0',
            display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <div>
              <div style={{ fontWeight: 800, color: '#065f46', marginBottom: 6 }}>
                {created.reset ? 'Password updated' : 'Account created'}: give these to the {R.one.toLowerCase()}
              </div>
              <div style={{ fontFamily: 'monospace', fontSize: 15, color: '#111' }}>
                ID: <strong>{created.id}</strong> &nbsp;·&nbsp; Password: <strong>{created.password}</strong>
              </div>
            </div>
            <div style={st.row}>
              <CopyButton text={`ID: ${created.id}\nPassword: ${created.password}`} />
              <button type="button" style={st.outlineBtn} onClick={() => setCreated(null)}>Done</button>
            </div>
          </div>
        ) : null}
      </form>

      <div style={{ ...st.row, justifyContent: 'space-between', marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#111' }}>
          {R.one} accounts <span style={{ ...st.muted, fontWeight: 600 }}>({students.length})</span>
        </h2>
        <input
          style={{ ...st.input, width: 240 }}
          placeholder="Search by ID"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {shown.length === 0 ? <p style={st.empty}>{students.length === 0 ? `No ${R.one.toLowerCase()} accounts yet.` : 'No match.'}</p> : (
        <div style={st.tableCard}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ backgroundColor: '#f9fafb' }}>
                <th style={st.th}>{R.one} ID</th><th style={st.th}>Added by</th><th style={st.th}>Status</th>
                <th style={st.th}>Class</th><th style={st.th}>Created</th><th style={st.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td style={{ ...st.td, fontWeight: 700, color: '#111' }}>{s.id}</td>
                  <td style={st.td}>
                    {s.source === 'admin'
                      ? <span style={st.badge('#fee2e2', '#b91c1c')}>Admin</span>
                      : <span style={st.badge('#f3f4f6', '#374151')}>School directory</span>}
                  </td>
                  <td style={st.td}>
                    {s.has_password
                      ? <span style={st.badge('#d1fae5', '#047857')}>Can log in</span>
                      : <span style={st.badge('#fef3c7', '#92400e')}>Password set at first login</span>}
                  </td>
                  <td style={st.td}>
                    {role === 'teacher'
                      ? (s.teaching_classes > 0
                        ? `Teaches ${s.teaching_classes} class${s.teaching_classes > 1 ? 'es' : ''}`
                        : <span style={st.muted}>No class yet: pick them as teacher on the Classes page</span>)
                      : (s.has_class
                        ? 'Enrolled'
                        : <span style={st.muted}>No class: borrows through requests</span>)}
                  </td>
                  <td style={st.td}>{formatDate(s.created_at)}</td>
                  <td style={st.td}>
                    {resetting?.id === s.id ? (
                      <div style={st.row}>
                        <input
                          style={{ ...st.input, width: 150, fontFamily: 'monospace' }}
                          aria-label={`New password for ${s.id}`}
                          value={resetting.password}
                          onChange={(e) => setResetting((r) => ({ ...r, password: e.target.value }))}
                        />
                        <button style={st.primaryBtn} onClick={saveReset}>Save</button>
                        <button style={st.outlineBtn} onClick={() => setResetting(null)}>Cancel</button>
                      </div>
                    ) : (
                      <button style={st.outlineBtn} onClick={() => setResetting({ id: s.id, password: generatePassword() })}>
                        Reset password
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>}
    </div>
  )
}
