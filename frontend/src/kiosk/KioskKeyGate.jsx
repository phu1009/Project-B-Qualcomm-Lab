import { useEffect, useState } from 'react'
import { clearKioskKey, getKioskKey, pingKiosk, setKioskKey } from './kioskApi.js'
import { kioskStyles as s } from './kioskStyles.js'

// Shows the page only once this device holds a valid kiosk key. The key is typed
// once (by whoever sets the tablet up) and remembered in this browser.
export default function KioskKeyGate({ title, children }) {
  const [state, setState] = useState(getKioskKey() ? 'checking' : 'needed')
  const [input, setInput] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (state !== 'checking') return
    let active = true
    pingKiosk(getKioskKey())
      .then(() => { if (active) setState('ok') })
      .catch((e) => {
        if (!active) return
        if (e.status === 401) { clearKioskKey(); setState('needed'); setError('The saved kiosk key is no longer valid.') }
        else { setError(e.message); setTimeout(() => active && setState('checking'), 5000) }
      })
    return () => { active = false }
  }, [state])

  const save = async (event) => {
    event.preventDefault()
    setError(null)
    try {
      await pingKiosk(input.trim())
      setKioskKey(input.trim())
      setState('ok')
    } catch (e) {
      setError(e.status === 401 ? 'That key is not right.' : e.message)
    }
  }

  if (state === 'ok') return children
  return (
    <div style={s.page}>
      <div style={s.panel}>
        <h1 style={s.title}>{title}</h1>
        {state === 'checking' ? (
          <p style={s.text}>Checking this device…</p>
        ) : (
          <form onSubmit={save} style={{ display: 'grid', gap: 12 }}>
            <p style={s.text}>Set up this tablet: enter the kiosk key from the lab admin (once).</p>
            <input
              style={s.input}
              type="password"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Kiosk key"
              aria-label="Kiosk key"
            />
            <button style={s.button} type="submit" disabled={!input.trim()}>Save</button>
          </form>
        )}
        {error ? <p style={s.error} role="alert">{error}</p> : null}
      </div>
    </div>
  )
}
