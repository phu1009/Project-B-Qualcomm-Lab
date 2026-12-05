import * as faceapi from 'face-api.js'
import { useCallback, useEffect, useRef, useState } from 'react'

// Camera + in-browser face check (face-api.js TinyFaceDetector and the tiny 68-point
// landmark model, both in /public/models). It answers "is there one face, close
// enough, and which way is the head turned?" so the page sends frames only when
// someone is there and, during a liveness challenge, only once the asked pose is
// held. Who it is, and whether it is real, is decided on the server.
//
// status: 'starting' | 'insecure' | 'no-camera' | 'none' | 'multiple' | 'too-far' | 'ready'
// readPose() -> { status, yaw, at }: the latest detection (yaw: see headYaw).
const DETECT_EVERY_MS = 400
const DETECT_FAST_MS = 150 // while a challenge runs
const MIN_FACE_RATIO = 0.18 // face height / frame height

let modelsPromise = null
const loadModels = () => {
  modelsPromise ??= Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models'),
  ])
  return modelsPromise
}

// Same rule as the face service (face_liveness.py): nose offset from the point
// between the eyes, divided by the eye distance, in raw (unmirrored) video pixels.
// Positive when the person turns to their own left.
const centre = (points) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
})
export const headYaw = (landmarks) => {
  const eyes = [centre(landmarks.getLeftEye()), centre(landmarks.getRightEye())].sort((a, b) => a.x - b.x)
  const nose = landmarks.positions[30] // nose tip
  const distance = eyes[1].x - eyes[0].x
  if (!nose || distance <= 0) return null
  return (nose.x - (eyes[0].x + eyes[1].x) / 2) / distance
}

export function useFaceCamera({ active = true, fast = false } = {}) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [status, setStatus] = useState('starting')
  const [error, setError] = useState(null)
  const [restartKey, setRestartKey] = useState(0)
  const poseRef = useRef({ status: 'starting', yaw: null, at: 0 })
  // Browsers only expose the camera on https (or localhost).
  const insecure = !window.isSecureContext || !navigator.mediaDevices?.getUserMedia

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  // Start (and restart after errors) the camera.
  useEffect(() => {
    if (!active || insecure) return undefined
    let cancelled = false
    let retry = null
    const start = async () => {
      try {
        await loadModels()
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        // If the camera disappears (unplugged, taken by another app), start again.
        stream.getVideoTracks()[0]?.addEventListener('ended', () => setRestartKey((k) => k + 1))
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setError(null)
        setStatus('none')
      } catch (e) {
        if (cancelled) return
        setStatus('no-camera')
        setError(`Camera unavailable (${e?.name ?? 'error'}). Retrying…`)
        retry = setTimeout(() => setRestartKey((k) => k + 1), 5000)
      }
    }
    void start()
    return () => { cancelled = true; clearTimeout(retry); stop() }
  }, [active, insecure, restartKey, stop])

  // Presence detection loop.
  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    let timer = null
    const tick = async () => {
      const video = videoRef.current
      if (!cancelled && video && video.readyState >= 2 && streamRef.current) {
        try {
          const faces = await faceapi
            .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
            .withFaceLandmarks(true)
          if (!cancelled) {
            let next = 'ready'
            if (faces.length === 0) next = 'none'
            else if (faces.length > 1) next = 'multiple'
            else if (faces[0].detection.box.height / video.videoHeight < MIN_FACE_RATIO) next = 'too-far'
            const yaw = faces.length === 1 ? headYaw(faces[0].landmarks) : null
            poseRef.current = { status: next, yaw, at: Date.now() }
            setStatus(next)
          }
        } catch { /* a dropped frame; try again */ }
      }
      if (!cancelled) timer = setTimeout(tick, fast ? DETECT_FAST_MS : DETECT_EVERY_MS)
    }
    timer = setTimeout(tick, DETECT_EVERY_MS)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [active, fast, restartKey])

  const readPose = useCallback(() => poseRef.current, [])

  // Current frame as a JPEG data URL.
  const capture = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return null
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.9)
  }, [])

  return {
    videoRef,
    status: insecure ? 'insecure' : status,
    error: insecure ? 'The camera needs a secure page. Open this page with https://' : error,
    capture,
    readPose,
    restart: () => setRestartKey((k) => k + 1),
  }
}

export const FACE_HINTS = {
  starting: 'Starting camera…',
  insecure: 'This page must be opened with https:// for the camera to work.',
  'no-camera': 'Camera unavailable. Retrying…',
  none: 'Look at the camera',
  multiple: 'One person at a time, please',
  'too-far': 'Come a little closer',
  ready: 'Hold still…',
}

// Keep a tablet screen on while the page is open (re-acquired when it becomes
// visible again; silently unavailable on browsers without the Wake Lock API).
export function useWakeLock(active = true) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined
    let lock = null
    let released = false
    const acquire = async () => {
      try { lock = await navigator.wakeLock.request('screen') } catch { /* denied or unsupported */ }
    }
    const onVisible = () => { if (document.visibilityState === 'visible' && !released) void acquire() }
    void acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      released = true
      document.removeEventListener('visibilitychange', onVisible)
      lock?.release().catch(() => {})
    }
  }, [active])
}
