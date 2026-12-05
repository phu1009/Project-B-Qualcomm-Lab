import { useEffect, useRef, useState } from 'react'
import KioskKeyGate from '../kiosk/KioskKeyGate.jsx'
import ChallengePrompt from '../kiosk/ChallengePrompt.jsx'
import { runFaceChallenge } from '../kiosk/faceChallenge.js'
import { checkRegistrant, registerFace, uploadFaceCapture } from '../kiosk/kioskApi.js'
import { FACE_HINTS, useFaceCamera, useWakeLock } from '../kiosk/useFaceCamera.js'
import { kioskStyles as s } from '../kiosk/kioskStyles.js'

// Face registration on the kiosk tablet: type a student or teacher id, hold still,
// then follow the liveness prompts (look straight / turn left / turn right). The
// server keeps exactly one face per person, the straight frame; an existing one is
// never replaced here (the lab admin clears it first).
const HOLD_MS = 2000

function Registration() {
  useWakeLock(true)
  const [step, setStep] = useState('id') // id | scan | challenge | saving | done
  const [id, setId] = useState('')
  const [person, setPerson] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [prompt, setPrompt] = useState(null)
  const { videoRef, status, error: cameraError, capture, readPose } = useFaceCamera({
    active: step === 'scan' || step === 'challenge', fast: step === 'challenge',
  })
  const readySince = useRef(null)
  const cancelled = useRef(false)

  const reset = () => {
    cancelled.current = true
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
      cancelled.current = false
      setStep('challenge')
      setError(null)
      try {
        const { challengeId, frames } = await runFaceChallenge({
          capture, readPose, onPrompt: setPrompt, isCancelled: () => cancelled.current,
        })
        setStep('saving')
        const { token } = await uploadFaceCapture(challengeId, frames)
        const result = await registerFace(person.id, token)
        setNotice(result.message)
        setStep('done')
      } catch (e) {
        if (e.code === 'cancelled') return
        setError(e.message)
        // Face rule or pose failures, or an expired challenge: try the camera again.
        const again = e.status === 422 || e.code === 'challenge_expired' || e.status === 0
        setStep(again ? 'scan' : 'id')
      }
    }, Math.max(0, HOLD_MS - (Date.now() - readySince.current)))
    return () => clearTimeout(timer)
  }, [step, status, capture, readPose, person])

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

        {step === 'scan' || step === 'challenge' || step === 'saving' ? (
          <>
            <p style={s.big}>{person?.id}</p>
            <div style={s.videoWrap}>
              <video ref={videoRef} style={s.video} autoPlay playsInline muted />
              <ChallengePrompt prompt={prompt} />
              {step === 'challenge' ? null : (
                <div style={s.hint} aria-live="polite">{step === 'saving' ? 'Saving…' : FACE_HINTS[status]}</div>
              )}
            </div>
            <p style={s.text}>Take off glasses, face the camera alone in good light, and follow the arrows.</p>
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
