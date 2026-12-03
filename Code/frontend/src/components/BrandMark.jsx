import { useState } from 'react'
import { TbBox } from 'react-icons/tb'

// Official Swinburne logo next to the app name (files in frontend/public, cropped from
// the official logo): 'full' = black + red block, 'mark' = black square only, for tight
// spots such as the collapsed sidebar. Falls back to the box icon if a file is missing.
const LOGOS = {
  full: { src: '/swinburne-logo.png', ratio: 400 / 202 },
  mark: { src: '/swinburne-mark.png', ratio: 1 },
}

export default function BrandMark({ size = 38, variant = 'full' }) {
  const [failed, setFailed] = useState(false)
  const logo = LOGOS[variant] ?? LOGOS.full
  if (failed) {
    return (
      <div style={{
        width: size, height: size, minWidth: size, backgroundColor: '#fff', borderRadius: 10,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <TbBox size={size * 0.58} color="#000" />
      </div>
    )
  }
  const width = Math.round(size * logo.ratio)
  return (
    <img
      src={logo.src}
      alt="Swinburne University of Technology"
      width={width}
      height={size}
      onError={() => setFailed(true)}
      style={{
        width, height: size, minWidth: width, display: 'block',
        border: '1px solid rgba(255,255,255,0.28)',
      }}
    />
  )
}

export function BrandName({ size = 13 }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
      <span style={{ color: '#fff', fontSize: size + 1, fontWeight: 800, letterSpacing: '0.02em' }}>SWINBURNE VIETNAM</span>
      <span style={{ color: '#9ca3af', fontSize: size - 1, fontWeight: 500 }}>Qualcomm Lab Management</span>
    </span>
  )
}
