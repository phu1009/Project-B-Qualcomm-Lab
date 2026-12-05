import { useState, useEffect, useMemo, useCallback } from 'react'
import { getStudentClassesApi, enrolStudentApi, unenrolStudentApi } from '../../api/admin.api.js'
import { useToast } from '../../components/Toast.jsx'
import { sessionText, overlaps } from '../../utils/classLabel.js'
import * as st from './adminStyles.js'

// Enrol one student in existing classes. Classes are grouped by course, and a
// course that runs in several sessions lists each session with its day, time
// and teacher, so the admin picks exactly the one the student attends.

const overlay = {
  position: 'fixed', inset: 0, display: 'flex', justifyContent: 'center', alignItems: 'center',
  background: 'rgba(0,0,0,0.65)', zIndex: 1000, padding: 24,
}
const modal = {
  width: '100%', maxWidth: 760, maxHeight: '88vh', display: 'flex', flexDirection: 'column',
  backgroundColor: '#fff', borderRadius: 20, padding: 28, boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
}
const redBtn = { ...st.primaryBtn, backgroundColor: '#dc2626', borderColor: '#dc2626' }
const sessionRow = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16,
  padding: '12px 16px', borderTop: '1px solid #f3f4f6',
}

export default function StudentClassesModal({ studentId, onClose, onChanged }) {
  const addToast = useToast()
  const [classes, setClasses] = useState(null)
  const [busy, setBusy] = useState(null)
  const [search, setSearch] = useState('')

  const load = useCallback(
    () => getStudentClassesApi(studentId).then((r) => setClasses(r.data)).catch((e) => addToast(e.message, 'error')),
    [studentId, addToast],
  )

  useEffect(() => {
    let active = true
    getStudentClassesApi(studentId)
      .then((r) => { if (active) setClasses(r.data) })
      .catch((e) => addToast(e.message, 'error'))
    return () => { active = false }
  }, [studentId, addToast])

  const enrolled = useMemo(() => (classes ?? []).filter((c) => c.enrolled), [classes])

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase()
    const byCourse = new Map()
    for (const c of classes ?? []) {
      if (q && !c.course_name.toLowerCase().includes(q)) continue
      if (!byCourse.has(c.course_name)) byCourse.set(c.course_name, [])
      byCourse.get(c.course_name).push(c)
    }
    return [...byCourse.entries()]
  }, [classes, search])

  const act = async (cls, action) => {
    setBusy(cls.id)
    try {
      const res = action === 'enrol'
        ? await enrolStudentApi(cls.id, studentId)
        : await unenrolStudentApi(cls.id, studentId)
      addToast(res.message, 'success')
      await load()
      onChanged?.()
    } catch (e) { addToast(e.message, 'error') } finally { setBusy(null) }
  }

  return (
    <div style={overlay} onClick={onClose}>
      <div style={modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Classes of ${studentId}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#111' }}>Classes of {studentId}</h3>
            <p style={{ ...st.muted, margin: '6px 0 0' }}>
              Pick the session the student attends. A course with several sessions lists each one with its day,
              time and teacher.
            </p>
          </div>
          <button style={st.outlineBtn} onClick={onClose}>Close</button>
        </div>

        <div style={{ ...st.row, justifyContent: 'space-between', margin: '18px 0 12px' }}>
          <div style={st.muted}>
            {enrolled.length === 0
              ? 'Not in any class yet.'
              : `In ${enrolled.length} class${enrolled.length > 1 ? 'es' : ''}: `
                + enrolled.map((c) => `${c.course_name} (${sessionText(c)})`).join(', ')}
          </div>
          <input
            style={{ ...st.input, width: 220 }}
            placeholder="Search course"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {classes === null ? <p style={st.empty}>Loading…</p> : null}
          {classes !== null && groups.length === 0
            ? <p style={st.empty}>{classes.length === 0 ? 'There are no classes yet: add one on the Classes page.' : 'No match.'}</p>
            : null}
          {groups.map(([course, sessions]) => (
            <div key={course} style={{ ...st.tableCard, flexShrink: 0 }}>
              <div style={{ padding: '12px 16px', backgroundColor: '#f9fafb', display: 'flex', gap: 10, alignItems: 'baseline' }}>
                <span style={{ fontWeight: 800, color: '#111', fontSize: 15 }}>{course}</span>
                {sessions.length > 1
                  ? <span style={st.badge('#fef3c7', '#92400e')}>{sessions.length} sessions: pick one</span>
                  : null}
              </div>
              {sessions.map((c) => {
                const clash = !c.enrolled && enrolled.find((e) => overlaps(e, c))
                return (
                  <div key={c.id} style={sessionRow}>
                    <div>
                      <div style={{ fontWeight: 700, color: '#111' }}>{sessionText(c)}</div>
                      <div style={st.muted}>
                        Teacher {c.teacher_id || 'none'} · Class #{c.id} · {c.student_count} student{c.student_count === 1 ? '' : 's'}
                      </div>
                      {clash ? (
                        <div style={{ ...st.muted, color: '#b45309', marginTop: 2 }}>
                          Clashes with {clash.course_name} ({sessionText(clash)})
                        </div>
                      ) : null}
                    </div>
                    <div style={{ ...st.row, flexWrap: 'nowrap' }}>
                      {c.enrolled ? (
                        <>
                          <span style={st.badge('#d1fae5', '#047857')}>
                            {c.added_by_admin ? 'Enrolled' : 'Enrolled (school directory)'}
                          </span>
                          {c.added_by_admin ? (
                            <button style={st.dangerBtn} disabled={busy === c.id} onClick={() => act(c, 'remove')}>
                              Remove
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <button
                          style={{ ...redBtn, opacity: clash || busy === c.id ? 0.45 : 1 }}
                          disabled={Boolean(clash) || busy === c.id}
                          onClick={() => act(c, 'enrol')}
                        >
                          {busy === c.id ? 'Enrolling…' : 'Enrol'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
