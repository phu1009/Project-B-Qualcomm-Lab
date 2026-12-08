import { useState, useEffect, useCallback, useMemo } from 'react'
import { getAccountsApi, createAccountApi, getClassesApi, resetAccountPasswordApi, deleteAccountApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import Loading from '../../components/Loading.jsx'
import * as st from './adminStyles.js'
import StudentClassesModal from './StudentClassesModal.jsx'
import { sessionText, overlaps } from '../../utils/classLabel.js'

const EMPTY = { id: '', role: 'student', password: '', class_ids: [] }

// 8 easy-to-read characters (no 0/O, 1/l/I), for a password reset.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
const generatePassword = () => {
  const bytes = new Uint32Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

// Students and teachers: everyone in the school directory, plus accounts made here
// for people who are not in it. A new student can be put into classes right away;
// a new teacher is picked as a class's teacher on the Classes page. A course that runs
// in several sessions lists each one with its day, time, teacher and class id, and two
// sessions at the same time cannot both be picked. Classes (per student) changes the
// enrolment later; Reset password gives an account a new password; Delete removes the
// account and everything that is theirs (refused while they have an item out).
export default function Accounts() {
  const addToast = useToast()
  const [accounts, setAccounts] = useState(null)
  const [classes, setClasses] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [classesFor, setClassesFor] = useState(null) // student id whose classes are open
  const [resetting, setResetting] = useState(null)   // { id, password }
  const [newPassword, setNewPassword] = useState(null) // { id, password } to hand over
  const [search, setSearch] = useState('')

  // Picker: classes grouped by course, sessions in week order.
  const courses = useMemo(() => {
    const byCourse = new Map()
    for (const c of [...classes].sort((a, b) => a.day_of_week - b.day_of_week || String(a.start_time).localeCompare(String(b.start_time)))) {
      if (!byCourse.has(c.course_name)) byCourse.set(c.course_name, [])
      byCourse.get(c.course_name).push(c)
    }
    return [...byCourse.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [classes])
  const picked = classes.filter((c) => form.class_ids.includes(c.id))
  const shown = (accounts ?? []).filter((a) => !search.trim() || a.id.toLowerCase().includes(search.trim().toLowerCase()))

  const saveReset = async () => {
    if (!resetting || resetting.password.length < 4) {
      addToast('The password needs at least 4 characters', 'error')
      return
    }
    try {
      await resetAccountPasswordApi(resetting.id, resetting.password)
      setNewPassword(resetting)
      setResetting(null)
      fetchAccounts()
    } catch (err) { addToast(err.message, 'error') }
  }

  const removeAccount = async (a) => {
    const what = a.role === 'teacher'
      ? 'Their classes will have no teacher, and requests waiting for their approval are cancelled.'
      : 'Their loan history, requests, face and check-ins are deleted too.'
    const after = a.source === 'admin'
      ? 'They will not be able to log in again.'
      : 'They are in the school directory: logging in again gives them a new, empty account.'
    if (!confirm(`Delete the account ${a.id}? ${what} ${after} This cannot be undone.`)) return
    try {
      await deleteAccountApi(a.id)
      addToast(`Account ${a.id} deleted`, 'success')
      if (resetting?.id === a.id) setResetting(null)
      if (newPassword?.id === a.id) setNewPassword(null)
      fetchAccounts()
    } catch (err) { addToast(err.message, 'error') }
  }

  const fetchAccounts = useCallback(
    () => getAccountsApi().then((r) => setAccounts(r.data)).catch((e) => addToast(e.message, 'error')),
    [addToast],
  )

  useEffect(() => {
    let active = true
    getAccountsApi().then((r) => { if (active) setAccounts(r.data) }).catch((e) => addToast(e.message, 'error'))
    getClassesApi(1, 100).then((r) => { if (active) setClasses(r.data) }).catch(() => {})
    return () => { active = false }
  }, [addToast])

  const toggleClass = (id) => setForm((f) => ({
    ...f, class_ids: f.class_ids.includes(id) ? f.class_ids.filter((x) => x !== id) : [...f.class_ids, id],
  }))

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const body = { id: form.id.trim(), role: form.role, password: form.password }
      if (form.role === 'student') body.class_ids = form.class_ids
      await createAccountApi(body)
      addToast(`Account ${body.id} created`, 'success')
      setForm(EMPTY)
      fetchAccounts()
    } catch (err) { addToast(err.message, 'error') }
    finally { setSaving(false) }
  }

  if (accounts === null) return <Loading />
  return (
    <div style={st.page}>
      <div style={st.header}>
        <h1 style={st.h1}>Accounts</h1>
        <p style={st.lead}>Students and teachers from the school directory, and accounts created here.</p>
      </div>

      <form onSubmit={submit} style={{ ...st.tableCard, padding: 20, marginBottom: 24, display: 'grid', gap: 14, maxWidth: 720 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>New account</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
            ID
            <input
              style={st.input} value={form.id} required autoComplete="off" placeholder="e.g. SWH01234"
              onChange={(e) => setForm({ ...form, id: e.target.value })}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
            Role
            <select
              style={st.input} value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value, class_ids: [] })}
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
            </select>
          </label>
        </div>
        <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
          Password (optional)
          <input
            style={st.input} type="password" value={form.password} autoComplete="new-password"
            placeholder="Leave empty: the first login sets it"
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
        {form.role === 'student' ? (
          <fieldset style={{ border: '1.5px solid #e5e7eb', borderRadius: 10, padding: '10px 14px', margin: 0 }}>
            <legend style={{ fontSize: 13, fontWeight: 600, padding: '0 4px' }}>Classes</legend>
            {classes.length === 0 ? <p style={st.muted}>No classes yet.</p> : (
              <div style={{ display: 'grid', gap: 10, maxHeight: 260, overflowY: 'auto' }}>
                {courses.map(([course, sessions]) => (
                  <div key={course}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#111', marginBottom: 4 }}>
                      {course}
                      {sessions.length > 1
                        ? <span style={{ ...st.badge('#fef3c7', '#92400e'), marginLeft: 8 }}>{sessions.length} sessions: pick one</span>
                        : null}
                    </div>
                    {sessions.map((c) => {
                      const clash = !form.class_ids.includes(c.id) && picked.find((p) => overlaps(p, c))
                      return (
                        <label key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, padding: '2px 0 2px 8px', opacity: clash ? 0.5 : 1 }}>
                          <input type="checkbox" disabled={Boolean(clash)} checked={form.class_ids.includes(c.id)} onChange={() => toggleClass(c.id)} />
                          <span><strong>{sessionText(c)}</strong> · Teacher {c.teacher_id || 'none'} · Class #{c.id}</span>
                          {clash ? <span style={{ ...st.muted, color: '#b45309' }}>clashes with {clash.course_name} ({sessionText(clash)})</span> : null}
                        </label>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}
          </fieldset>
        ) : (
          <p style={st.muted}>Make them a class&apos;s teacher on the Classes page.</p>
        )}
        <div>
          <button type="submit" style={st.primaryBtn} disabled={saving || !form.id.trim()}>
            {saving ? 'Creating…' : 'Create account'}
          </button>
        </div>
      </form>

      {newPassword ? (
        <div style={{
          marginBottom: 16, padding: 16, borderRadius: 12, backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0',
          display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ fontFamily: 'monospace', fontSize: 15, color: '#111' }}>
            <strong style={{ fontFamily: 'inherit', color: '#065f46' }}>Password updated: give these to them</strong>
            <div>ID: <strong>{newPassword.id}</strong> · Password: <strong>{newPassword.password}</strong></div>
          </div>
          <button type="button" style={st.outlineBtn} onClick={() => setNewPassword(null)}>Done</button>
        </div>
      ) : null}

      <div style={{ ...st.row, justifyContent: 'flex-end', marginBottom: 12 }}>
        <input style={{ ...st.input, width: 240 }} placeholder="Search by ID" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div style={st.tableCard}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ backgroundColor: '#f9fafb' }}>
              <th style={st.th}>ID</th><th style={st.th}>Role</th><th style={st.th}>From</th>
              <th style={st.th}>Password</th><th style={st.th}>Face</th><th style={st.th}>Classes</th>
              <th style={st.th}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.id}>
                <td style={{ ...st.td, fontWeight: 600, color: '#111' }}>{a.id}</td>
                <td style={st.td}>{a.role}</td>
                <td style={st.td}>
                  {a.source === 'admin'
                    ? <span style={st.badge('#eef2ff', '#4338ca')}>Created by {a.created_by}</span>
                    : <span style={st.badge('#f3f4f6', '#374151')}>Directory</span>}
                </td>
                <td style={st.td}>{a.has_password ? 'Set' : 'Not yet'}</td>
                <td style={st.td}>{a.has_face ? 'Registered' : '—'}</td>
                <td style={st.td}>{a.class_count}</td>
                <td style={st.td}>
                  {resetting?.id === a.id ? (
                    <div style={st.row}>
                      <input
                        style={{ ...st.input, width: 140, fontFamily: 'monospace' }}
                        aria-label={`New password for ${a.id}`}
                        value={resetting.password}
                        onChange={(e) => setResetting((r) => ({ ...r, password: e.target.value }))}
                      />
                      <button type="button" style={st.primaryBtn} onClick={saveReset}>Save</button>
                      <button type="button" style={st.outlineBtn} onClick={() => setResetting(null)}>Cancel</button>
                    </div>
                  ) : (
                    <div style={st.row}>
                      {a.role === 'student'
                        ? <button type="button" style={st.outlineBtn} onClick={() => setClassesFor(a.id)}>Classes</button>
                        : null}
                      {a.has_account
                        ? <button type="button" style={st.outlineBtn} onClick={() => setResetting({ id: a.id, password: generatePassword() })}>Reset password</button>
                        : null}
                      {a.has_account
                        ? <button type="button" style={st.dangerBtn} onClick={() => removeAccount(a)}>Delete</button>
                        : null}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {classesFor ? (
        <StudentClassesModal studentId={classesFor} onClose={() => setClassesFor(null)} onChanged={fetchAccounts} />
      ) : null}
    </div>
  )
}
