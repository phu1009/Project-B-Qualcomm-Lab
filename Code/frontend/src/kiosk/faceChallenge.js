import { getChallenge, KioskError } from './kioskApi.js'

// Liveness challenge on the tablet. The server picks straight / left / right in a
// random order. For each one the page shows the prompt and watches the head
// direction (useFaceCamera's readPose); the frame is taken only once the pose has
// been held for HOLD_MS, so a slow turn never sends the wrong picture. The server
// still decides whether every frame is real and right.
export const HOLD_MS = 350
export const STEP_TIMEOUT_MS = 7000
const DONE_PAUSE_MS = 500
const POLL_MS = 80

// Slightly stricter than the server (face_liveness.py: 0.10 / 0.20), so a frame the
// tablet accepts is clearly on the right side of the server's limits.
export const STRAIGHT_MAX = 0.07
export const TURN_MIN = 0.26

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

export const poseOf = (yaw) => {
  if (yaw == null) return null
  if (Math.abs(yaw) <= STRAIGHT_MAX) return 'straight'
  if (yaw >= TURN_MIN) return 'left'
  if (yaw <= -TURN_MIN) return 'right'
  return null
}

// What to tell the person while the pose is not there yet.
const nudge = (want, seen) => {
  if (seen.status === 'none') return 'Keep your face in view'
  if (seen.status === 'multiple') return 'One person at a time, please'
  if (seen.status === 'too-far') return 'Come a little closer'
  if (want === 'straight') return 'Face the camera'
  return 'A little more…'
}

// Resolves to { challengeId, frames }. onPrompt({ pose, step, total, state, hint })
// shows progress (state: 'turn' | 'hold' | 'done') and onPrompt(null) clears it;
// isCancelled() stops the challenge. `challenge` is one the server already gave
// (kiosk check-in); without it a new one is fetched.
export async function runFaceChallenge({ capture, readPose, onPrompt, isCancelled = () => false, challenge = null }) {
  const data = challenge ?? (await getChallenge()).data
  const flip = data.yaw_flip ? -1 : 1
  const frames = []
  let shown = ''
  const show = (prompt) => { // only re-render when something changes
    const key = JSON.stringify(prompt)
    if (key !== shown) { shown = key; onPrompt(prompt) }
  }
  try {
    for (const [index, pose] of data.poses.entries()) {
      const base = { pose, step: index + 1, total: data.poses.length }
      const started = Date.now()
      let heldSince = null
      let frame = null
      while (!frame) {
        if (isCancelled()) throw new KioskError('Cancelled', 0, 'cancelled')
        if (Date.now() - started > STEP_TIMEOUT_MS)
          throw new KioskError("We couldn't see that turn. Let's try again.", 0, 'pose_timeout')
        const seen = readPose()
        const yaw = seen.yaw == null ? null : seen.yaw * flip
        const fresh = Date.now() - seen.at < 600
        const right = fresh && seen.status === 'ready' && poseOf(yaw) === pose
        if (right) {
          heldSince ??= Date.now()
          show({ ...base, state: 'hold', hint: 'Hold it…' })
          if (Date.now() - heldSince >= HOLD_MS) frame = capture()
        } else {
          heldSince = null
          show({ ...base, state: 'turn', hint: fresh ? nudge(pose, seen) : 'Keep your face in view' })
        }
        if (!frame) await wait(POLL_MS)
      }
      frames.push(frame)
      show({ ...base, state: 'done', hint: 'Got it' })
      await wait(DONE_PAUSE_MS)
    }
  } finally {
    onPrompt(null)
  }
  return { challengeId: data.challenge_id, frames }
}
