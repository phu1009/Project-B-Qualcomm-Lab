import { useEffect, useRef, useState } from 'react'
import QRCode from 'react-qr-code'
import KioskKeyGate from '../kiosk/KioskKeyGate.jsx'
import { identifyFace } from '../kiosk/kioskApi.js'
import { FACE_HINTS, useFaceCamera, useWakeLock } from '../kiosk/useFaceCamera.js'
import { kioskStyles as s } from '../kiosk/kioskStyles.js'

// Attendance kiosk, left open on a tablet. A frame is sent only after one face
// has been in view for HOLD_MS; after every answer the page waits COOLDOWN_MS
// before looking again. It never logs anyone in.
const HOLD_MS = 1200
const MESSAGE_MS = 4500
const COOLDOWN_MS = 2500
const ERROR_BACKOFF_MS = 5000

function AttendanceKiosk() {
  useWakeLock(true)
  const { videoRef, status, error: cameraError, capture } = useFaceCamera({ active: true })
  const [phase, setPhase] = useState('watching') // watching | sending | showing | cooldown
  const [result, setResult] = useState(null)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const readySince = useRef(null)

  // Send one frame once a single face has been held long enough.
  useEffect(() => {
    if (phase !== 'watching') { readySince.current = null; return }
    if (status !== 'ready') { readySince.current = null; return }
    readySince.current ??= Date.now()
    const wait = Math.max(0, HOLD_MS - (Date.now() - readySince.current))
    const timer = setTimeout(async () => {
      const frame = capture()
      // No frame yet (camera still warming up): look again shortly instead of waiting forever.
      if (!frame) { setPhase('cooldown'); return }
      setPhase('sending')
      try {
        const { data } = await identifyFace(frame.split(',')[1])
        setResult(data)
      } catch (e) {
        setResult({ status: 'error', message: e.message })
      }
      setPhase('showing')
    }, wait)
    return () => clearTimeout(timer)
  }, [phase, status, capture])

  // How long a result stays: the QR until it expires, messages briefly, errors back off.
  useEffect(() => {
    if (phase !== 'showing' || !result) return undefined
    const until = result.status === 'ok'
      ? new Date(result.expires_at).getTime()
      : Date.now() + (result.status === 'error' ? ERROR_BACKOFF_MS : MESSAGE_MS)
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left <= 0) { setResult(null); setPhase('cooldown') }
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [phase, result])

  useEffect(() => {
    if (phase !== 'cooldown') return undefined
    const timer = setTimeout(() => setPhase('watching'), COOLDOWN_MS)
    return () => clearTimeout(timer)
  }, [phase])

  const done = () => { setResult(null); setPhase('cooldown') }
  const hint = phase === 'sending' ? 'Checking…' : phase === 'cooldown' ? 'Next person…' : FACE_HINTS[status]

  // The <video> stays mounted the whole time (only hidden while a result is
  // shown): unmounting it dropped the camera stream, so after the first answer
  // the page showed a black frame and stayed on "Hold still…".
  const showingResult = phase === 'showing' && result
  return (
    <div style={s.page}>
      <div style={s.panel}>
        <h1 style={s.title}>Class check-in</h1>
        {showingResult && result.status === 'ok' ? (
          <>
            <p style={s.big}>Hi {result.user_id}: {result.course_name}</p>
            <p style={s.text}>Open <b>Check in</b> in the app and scan this code.</p>
            <div style={s.qrBox}><QRCode value={result.qr} size={280} /></div>
            <p style={s.text}>Expires in {secondsLeft} s</p>
            <button type="button" style={s.secondary} onClick={done}>Done</button>
          </>
        ) : showingResult ? (
          <>
            {result.user_id ? <p style={s.big}>Hi {result.user_id}</p> : null}
            <p style={result.status === 'already' ? s.ok : s.error} role="status">{result.message}</p>
          </>
        ) : null}
        <div style={{ ...s.videoWrap, display: showingResult ? 'none' : undefined }}>
          <video ref={videoRef} style={s.video} autoPlay playsInline muted />
          <div style={s.hint} aria-live="polite">{hint}</div>
        </div>
        {showingResult ? null : (
          <>
            <p style={s.text}>Look at the camera to check in to your class.</p>
            {cameraError ? <p style={s.error} role="alert">{cameraError}</p> : null}
          </>
        )}
      </div>
    </div>
  )
}

export default function Kiosk() {
  return (
    <KioskKeyGate title="Class check-in">
      <AttendanceKiosk />
    </KioskKeyGate>
  )
}
