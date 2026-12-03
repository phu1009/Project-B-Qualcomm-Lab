import * as faceapi from 'face-api.js'
import { useCallback, useEffect, useRef, useState } from 'react'

// Camera + in-browser face presence check (face-api.js TinyFaceDetector, models
// in /public/models). It only answers "is there one face, close enough?" so the
// page sends frames to the server only when someone is actually there; who it
// is, and whether it is real, is decided on the server.
//
// status: 'starting' | 'insecure' | 'no-camera' | 'none' | 'multiple' | 'too-far' | 'ready'
const DETECT_EVERY_MS = 400
const MIN_FACE_RATIO = 0.18 // face height / frame height

let modelsPromise = null
const loadModels = () => {
  modelsPromise ??= faceapi.nets.tinyFaceDetector.loadFromUri('/models')
  return modelsPromise
}

export function useFaceCamera({ active = true } = {}) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [status, setStatus] = useState('starting')
  const [error, setError] = useState(null)
  const [restartKey, setRestartKey] = useState(0)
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
          const faces = await faceapi.detectAllFaces(
            video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }),
          )
          if (!cancelled) {
            if (faces.length === 0) setStatus('none')
            else if (faces.length > 1) setStatus('multiple')
            else setStatus(faces[0].box.height / video.videoHeight < MIN_FACE_RATIO ? 'too-far' : 'ready')
          }
        } catch { /* a dropped frame; try again */ }
      }
      if (!cancelled) timer = setTimeout(tick, DETECT_EVERY_MS)
    }
    timer = setTimeout(tick, DETECT_EVERY_MS)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [active, restartKey])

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
