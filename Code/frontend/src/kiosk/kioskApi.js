// Calls from the kiosk tablet (attendance and face registration). They go to the
// same origin (/api, proxied by the dev server) and carry the kiosk key that was
// entered once on this device. No user session is ever created here.
const STORAGE_KEY = 'kioskKey'

export const getKioskKey = () => {
  try { return window.localStorage.getItem(STORAGE_KEY) ?? '' } catch { return '' }
}
export const setKioskKey = (key) => {
  try { window.localStorage.setItem(STORAGE_KEY, key) } catch { /* private mode: keep in memory only */ }
}
export const clearKioskKey = () => {
  try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
}

export class KioskError extends Error {
  constructor(message, status, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const kioskFetch = async (method, path, body, key = getKioskKey()) => {
  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'omit',
      headers: { 'X-Kiosk-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new KioskError('Cannot reach the server. Retrying…', 0, 'network')
  }
  const text = await res.text()
  let data = {}
  try { data = text ? JSON.parse(text) : {} } catch { /* non-JSON error page */ }
  if (!res.ok) throw new KioskError(data.message ?? `Request failed (${res.status})`, res.status, data.code)
  return data
}

export const pingKiosk = (key) => kioskFetch('GET', '/api/kiosk/ping', null, key)
// Liveness challenge: { challenge_id, poses, expires_in } (see faceChallenge.jsx)
export const getChallenge = () => kioskFetch('POST', '/api/kiosk/challenge')
// Attendance. The screen polls for its code (shown as a QR for the app to scan) and
// gets the claim once someone has scanned it: { display_id, code, expires_at, claim }.
export const pollDisplay = (displayId) =>
  kioskFetch('POST', '/api/kiosk/display', displayId ? { display_id: displayId } : {})
// No phone: { user_id } typed at the kiosk. Either way the face is then checked
// against that one account.
export const claimCheckIn = (who) => kioskFetch('POST', '/api/kiosk/claim', who)
export const cancelCheckIn = (claimId) => kioskFetch('POST', '/api/kiosk/cancel', { claim_id: claimId })
export const verifyCheckIn = (claimId, challengeId, frames) =>
  kioskFetch('POST', '/api/kiosk/verify', { claim_id: claimId, challenge_id: challengeId, frames })
export const checkRegistrant = (id) =>
  kioskFetch('POST', '/api/auth/face/check-student', { id, mode: 'face-registration' })
export const uploadFaceCapture = (challengeId, frames) =>
  kioskFetch('POST', '/api/auth/face/capture', { challenge_id: challengeId, frames })
export const registerFace = (userId, faceToken) =>
  kioskFetch('POST', '/api/auth/face/verify', { user_id: userId, faceToken, mode: 'face-registration' })
