// Shared look for the admin pages (same values as the existing pages' inline styles).
export const page = { padding: '40px 48px' }
export const h1 = { fontWeight: 800, fontSize: '2rem', color: '#111', margin: 0 }
export const lead = { fontSize: '14px', color: '#6b7280', marginTop: '6px', marginBottom: 0 }
export const header = { marginBottom: '28px' }
export const tableCard = { backgroundColor: '#fff', border: '1px solid #e5e7eb', borderRadius: '16px', overflow: 'hidden' }
export const th = {
  textAlign: 'left', padding: '12px 16px', borderBottom: '1px solid #e5e7eb',
  fontSize: '12px', color: '#6b7280', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em',
}
export const td = { padding: '14px 16px', borderBottom: '1px solid #f3f4f6', fontSize: '14px', color: '#374151', verticalAlign: 'top' }
export const idBadge = { fontSize: '12px', color: '#6b7280', fontWeight: 600 }
export const empty = { color: '#9ca3af', textAlign: 'center', padding: '48px 0' }
export const muted = { color: '#6b7280', fontSize: '13px' }
const pill = {
  padding: '8px 16px', borderRadius: '999px', backgroundColor: 'transparent',
  fontWeight: 600, fontSize: '13px', cursor: 'pointer', whiteSpace: 'nowrap',
}
export const outlineBtn = { ...pill, color: '#374151', border: '1.5px solid #e5e7eb' }
export const okBtn = { ...pill, color: '#047857', border: '1.5px solid #6ee7b7' }
export const dangerBtn = { ...pill, color: '#dc2626', border: '1.5px solid #fca5a5' }
export const primaryBtn = { ...pill, backgroundColor: '#111827', color: '#fff', border: '1.5px solid #111827' }
export const input = {
  padding: '9px 12px', borderRadius: '10px', border: '1.5px solid #e5e7eb',
  fontSize: '14px', width: '100%', boxSizing: 'border-box',
}
export const badge = (bg, color) => ({
  display: 'inline-block', padding: '3px 10px', borderRadius: '999px',
  backgroundColor: bg, color, fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap',
})
export const row = { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }
