import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'react-qr-code'
import KioskKeyGate from '../kiosk/KioskKeyGate.jsx'
import ChallengePrompt from '../kiosk/ChallengePrompt.jsx'
import { runFaceChallenge } from '../kiosk/faceChallenge.js'
import { cancelCheckIn, claimCheckIn, pollDisplay, verifyCheckIn } from '../kiosk/kioskApi.js'
import { FACE_HINTS, useFaceCamera, useWakeLock } from '../kiosk/useFaceCamera.js'
import { kioskStyles as s } from '../kiosk/kioskStyles.js'

// Attendance kiosk, left open on a tablet. Two steps:
//   1. Who: the screen shows a QR code that changes every ~20 s; the person scans
//      it in the app (Check in → Scan kiosk code), and the kiosk sees that on its
//      next poll. Without a phone they type their id.
//   2. Face: a liveness challenge (look straight / turn left / turn right in the
//      server's order); the server compares the face with that one account and,
//      on a match, records attendance. Up to 3 tries, then back to step 1.
// It never logs anyone in.
const MESSAGE_MS = 4500
const RETRY_MS = 2500
const MAX_POSE_RETRIES = 2
const POLL_MS = 1000

function AttendanceKiosk() {
  useWakeLock(true)
  // who | claiming | face | sending | result
  const [phase, setPhase] = useState('who')
  const [typing, setTyping] = useState(false)
  const [typedId, setTypedId] = useState('')
  const [claim, setClaim] = useState(null) // { claim_id, user_id, course_name, start_time }
  const [challenge, setChallenge] = useState(null)
  const [result, setResult] = useState(null) // { status, message, attempts_left?, final }
  const [whoError, setWhoError] = useState(null)
  const [prompt, setPrompt] = useState(null)
  const [screenCode, setScreenCode] = useState(null)
  const displayId = useRef(null)
  // The face camera stays on between tries, so a retry does not restart it.
  const retrying = phase === 'result' && result && !result.final
  const { videoRef, status, error: cameraError, capture, readPose } = useFaceCamera({
    active: phase === 'face' || phase === 'sending' || Boolean(retrying), fast: phase === 'face',
  })
  const running = useRef(false)
  const poseRetries = useRef(0)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  // Back to step 1. Drops the claim on the server too (Cancel / Not me, or a
  // challenge given up), so the next person can scan.
  const startOver = useCallback(() => {
    if (claim?.claim_id) cancelCheckIn(claim.claim_id).catch(() => {})
    setPhase('who'); setClaim(null); setChallenge(null); setResult(null)
    setPrompt(null); setTypedId(''); setTyping(false)
  }, [claim])

  const startFace = useCallback((claimed) => {
    setClaim(claimed)
    setChallenge(claimed.challenge)
    poseRetries.current = 0
    setPhase('face')
  }, [])

  // Step 1, with a phone: show this screen's code and wait until the app scans it.
  useEffect(() => {
    if (phase !== 'who' || typing) return undefined
    let stopped = false
    let timer
    const poll = async () => {
      try {
        const { data } = await pollDisplay(displayId.current)
        if (stopped) return
        displayId.current = data.display_id
        setScreenCode(data.code)
        setWhoError(null)
        if (data.claim) { startFace(data.claim); return }
      } catch (e) {
        if (!stopped) setWhoError(e.message)
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [phase, typing, startFace])

  // Step 1, without a phone: a typed id.
  const submitWho = useCallback(async (who) => {
    setPhase('claiming')
    setWhoError(null)
    try {
      const { data } = await claimCheckIn(who)
      if (data.status === 'already') {
        setResult({ ...data, final: true })
        setPhase('result')
        return
      }
      startFace(data)
    } catch (e) {
      setWhoError(e.message)
      setPhase('who')
    }
  }, [startFace])

  // Step 2: run the challenge once the camera has started, then verify.
  useEffect(() => {
    if (phase !== 'face' || !claim || running.current) return
    if (status === 'starting' || status === 'insecure') return
    running.current = true
    void (async () => {
      try {
        const { challengeId, frames } = await runFaceChallenge({
          capture, readPose, onPrompt: setPrompt, challenge,
          isCancelled: () => !mounted.current,
        })
        setPhase('sending')
        const { data } = await verifyCheckIn(claim.claim_id, challengeId, frames)
        const again = (data.status === 'no_match' || data.status === 'rejected') && data.attempts_left > 0
        setChallenge(again ? data.challenge : null)
        setResult({ ...data, final: !again })
      } catch (e) {
        if (e.code === 'cancelled') return
        // The person did not turn in time: try again with a fresh challenge, a few times.
        const again = e.code === 'pose_timeout' && poseRetries.current < MAX_POSE_RETRIES
        if (again) poseRetries.current += 1
        setChallenge(null)
        setResult({ status: 'error', message: e.message, final: !again })
      } finally {
        running.current = false
      }
      setPhase('result')
    })()
  }, [phase, claim, challenge, status, capture, readPose])

  // After a result: try the face again, or go back to step 1.
  useEffect(() => {
    if (phase !== 'result' || !result) return undefined
    const timer = setTimeout(() => {
      if (result.final) startOver()
      else { setResult(null); setPhase('face') }
    }, result.final ? MESSAGE_MS : RETRY_MS)
    return () => clearTimeout(timer)
  }, [phase, result, startOver])

  const ok = result?.status === 'ok' || result?.status === 'already'
  return (
    <div style={s.page}>
      <div style={s.panel}>
        <h1 style={s.title}>Class check-in</h1>

        {phase === 'who' || phase === 'claiming' ? (
          typing ? (
            <form
              style={{ display: 'grid', gap: 12 }}
              onSubmit={(e) => { e.preventDefault(); if (typedId.trim()) void submitWho({ user_id: typedId.trim() }) }}
            >
              <p style={s.text}>Type your student or teacher id.</p>
              <input
                style={s.input} value={typedId} onChange={(e) => setTypedId(e.target.value)}
                placeholder="e.g. user2" aria-label="Student or teacher id" autoComplete="off" autoCapitalize="none"
              />
              <button style={s.button} type="submit" disabled={!typedId.trim() || phase === 'claiming'}>
                {phase === 'claiming' ? 'Checking…' : 'Continue'}
              </button>
              <button type="button" style={s.secondary} onClick={() => { setTyping(false); setWhoError(null) }}>
                Scan with the app instead
              </button>
            </form>
          ) : (
            <>
              <p style={s.text}>
                In the app, open <b>Check in</b>, tap <b>Scan kiosk code</b> and scan this.
              </p>
              <div style={s.qrBox} aria-label="Check-in code for the app">
                {screenCode ? <QRCode value={screenCode} size={300} /> : <div style={{ width: 300, height: 300 }} />}
              </div>
              <p style={{ ...s.text, fontSize: 16 }}>The code changes every few seconds, so a photo of it soon stops working.</p>
              <button type="button" style={s.secondary} onClick={() => { setTyping(true); setWhoError(null) }}>
                No phone? Type my id
              </button>
            </>
          )
        ) : null}

        {claim && (phase === 'face' || phase === 'sending' || retrying) ? (
          <p style={s.big}>{claim.user_id}: {claim.course_name}</p>
        ) : null}

        {/* The video stays mounted between tries: unmounting it drops the camera stream. */}
        {phase === 'face' || phase === 'sending' || retrying ? (
          <>
            <div style={s.videoWrap}>
              <video ref={videoRef} style={s.video} autoPlay playsInline muted />
              <ChallengePrompt prompt={prompt} />
              {retrying ? (
                <div style={{ ...s.hint, color: '#fca5a5' }} role="status">
                  {result.message} Trying again{result.attempts_left != null ? ` (${result.attempts_left} left)` : ''}…
                </div>
              ) : phase === 'sending' || !prompt ? (
                <div style={s.hint} aria-live="polite">{phase === 'sending' ? 'Checking…' : FACE_HINTS[status]}</div>
              ) : null}
            </div>
            <p style={s.text}>Please take off glasses and follow the arrows.</p>
            {cameraError ? <p style={s.error} role="alert">{cameraError}</p> : null}
            <button type="button" style={s.secondary} onClick={startOver} disabled={phase !== 'face'}>Not me / Cancel</button>
          </>
        ) : null}

        {phase === 'result' && result?.final ? (
          <>
            {result.user_id ? <p style={s.big}>{result.user_id}</p> : null}
            <p style={ok ? s.ok : s.error} role="status">{ok ? `✓ ${result.message}` : result.message}</p>
          </>
        ) : null}

        {whoError && (phase === 'who' || phase === 'claiming') ? <p style={s.error} role="alert">{whoError}</p> : null}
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
