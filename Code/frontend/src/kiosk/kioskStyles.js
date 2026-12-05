// Full-screen tablet pages: large type, high contrast, nothing to navigate to.
export const kioskStyles = {
  page: {
    minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: '#0f172a', color: '#f8fafc', padding: 24, boxSizing: 'border-box',
    fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  },
  panel: { width: 'min(720px, 100%)', display: 'grid', gap: 16, textAlign: 'center' },
  title: { margin: 0, fontSize: 32, fontWeight: 700 },
  text: { margin: 0, fontSize: 20, color: '#cbd5e1' },
  big: { margin: 0, fontSize: 28, fontWeight: 700 },
  error: { margin: 0, fontSize: 18, color: '#fca5a5' },
  ok: { margin: 0, fontSize: 22, color: '#86efac', fontWeight: 600 },
  input: {
    fontSize: 22, padding: '12px 16px', borderRadius: 10, border: '1px solid #475569',
    background: '#1e293b', color: '#f8fafc',
  },
  button: {
    fontSize: 20, padding: '14px 18px', borderRadius: 10, border: 'none',
    background: '#2563eb', color: '#ffffff', fontWeight: 600, cursor: 'pointer',
  },
  secondary: {
    fontSize: 18, padding: '12px 16px', borderRadius: 10, border: '1px solid #475569',
    background: 'transparent', color: '#f8fafc', cursor: 'pointer',
  },
  videoWrap: {
    position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 16,
    overflow: 'hidden', background: '#000',
  },
  video: { width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' },
  hint: {
    position: 'absolute', left: 0, right: 0, bottom: 0, padding: '12px 16px',
    background: 'rgba(15, 23, 42, 0.75)', fontSize: 22, fontWeight: 600,
  },
  qrBox: { background: '#ffffff', padding: 20, borderRadius: 16, justifySelf: 'center' },
  // Liveness prompt over the video: a large arrow and the instruction.
  prompt: {
    position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', gap: 8,
    background: 'rgba(15, 23, 42, 0.35)', pointerEvents: 'none',
  },
  promptArrow: { fontSize: 120, lineHeight: 1, fontWeight: 700, textShadow: '0 2px 12px #000' },
  promptText: { fontSize: 30, fontWeight: 700, textShadow: '0 2px 8px #000' },
  promptStep: { fontSize: 18, color: '#cbd5e1' },
}
