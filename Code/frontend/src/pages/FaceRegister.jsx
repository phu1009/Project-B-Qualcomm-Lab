import { useEffect, useRef, useState } from 'react'
import KioskKeyGate from '../kiosk/KioskKeyGate.jsx'
import { checkRegistrant, registerFace, uploadFaceCapture } from '../kiosk/kioskApi.js'
import { FACE_HINTS, useFaceCamera, useWakeLock } from '../kiosk/useFaceCamera.js'
import { kioskStyles as s } from '../kiosk/kioskStyles.js'

// Face registration on the kiosk tablet: type a student or teacher id, then hold
// still. The server keeps exactly one face per person; an existing one is never
// replaced here (the lab admin clears it first).
const HOLD_MS = 2000

function Registration() {
  useWakeLock(true)
  const [step, setStep] = useState('id') // id | scan | saving | done
  const [id, setId] = useState('')
  const [person, setPerson] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const { videoRef, status, error: cameraError, capture } = useFaceCamera({ active: step === 'scan' })
  const readySince = useRef(null)

  const reset = () => {
    setStep('id'); setId(''); setPerson(null); setError(null); setNotice(null)
  }

  const checkId = async (event) => {
    event.preventDefault()
    setError(null)
    try {
      const result = await checkRegistrant(id.trim())
      setPerson({ id: result.studentId, role: result.role })
      setStep('scan')
    } catch (e) {
      setError(e.message)
    }
  }

  useEffect(() => {
    if (step !== 'scan' || status !== 'ready') { readySince.current = null; return undefined }
    readySince.current ??= Date.now()
    const timer = setTimeout(async () => {
      const frame = capture()
      if (!frame) return
      setStep('saving')
      setError(null)
      try {
        const { token } = await uploadFaceCapture(frame)
        const result = await registerFace(person.id, token)
        setNotice(result.message)
        setStep('done')
      } catch (e) {
        setError(e.message)
        // Face rule failures (no face, several, too small, spoof): look again.
        setStep(e.status === 422 ? 'scan' : 'id')
      }
    }, Math.max(0, HOLD_MS - (Date.now() - readySince.current)))
    return () => clearTimeout(timer)
  }, [step, status, capture, person])

  useEffect(() => {
    if (step !== 'done') return undefined
    const timer = setTimeout(reset, 6000)
    return () => clearTimeout(timer)
  }, [step])

  return (
    <div style={s.page}>
      <div style={s.panel}>
        <h1 style={s.title}>Face registration</h1>
        {step === 'id' ? (
          <form onSubmit={checkId} style={{ display: 'grid', gap: 12 }}>
            <p style={s.text}>Enter your student or teacher id.</p>
            <input
              style={s.input}
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="e.g. user5"
              aria-label="Student or teacher id"
              autoComplete="off"
              autoCapitalize="none"
            />
            <button style={s.button} type="submit" disabled={!id.trim()}>Continue</button>
          </form>
        ) : null}

        {step === 'scan' || step === 'saving' ? (
          <>
            <p style={s.big}>{person?.id}</p>
            <div style={s.videoWrap}>
              <video ref={videoRef} style={s.video} autoPlay playsInline muted />
              <div style={s.hint} aria-live="polite">{step === 'saving' ? 'Saving…' : FACE_HINTS[status]}</div>
            </div>
            <p style={s.text}>Face the camera alone, in good light, without glasses if possible.</p>
            {cameraError ? <p style={s.error} role="alert">{cameraError}</p> : null}
            <button type="button" style={s.secondary} onClick={reset} disabled={step === 'saving'}>Cancel</button>
          </>
        ) : null}

        {step === 'done' ? (
          <>
            <p style={s.ok} role="status">{notice}</p>
            <p style={s.text}>{person?.id} can now check in at the attendance kiosk.</p>
            <button type="button" style={s.button} onClick={reset}>Register someone else</button>
          </>
        ) : null}

        {error ? <p style={s.error} role="alert">{error}</p> : null}
      </div>
    </div>
  )
}

export default function FaceRegister() {
  return (
    <KioskKeyGate title="Face registration">
      <Registration />
    </KioskKeyGate>
  )
}
