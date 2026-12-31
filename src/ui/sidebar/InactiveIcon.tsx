import type { ReactNode } from 'react'
import type { ID } from '../../shared/types'
import type { BrowserState } from '../store'

export function showInactive(s: BrowserState, id: ID) {
  if (!s.data.settings.inactiveTabAppearance) return false
  const guest = s.awake[id]
  // An extension discard keeps a slot to preserve its tab ID and history.
  // Its mount key outlives the discard, so don't use the key alone.
  if (guest)
    return !!(
      guest.discardKey &&
      !guest.hasDocument &&
      !guest.loading &&
      !guest.elsewhere &&
      !guest.error
    )
  return !!s.inactivePages[id]
}

export function inactiveDescription(inactive: boolean, existing?: string) {
  if (!inactive) return existing
  return existing ? existing + ', inactive tab' : 'Inactive tab'
}

// Keep the normal icon, hit box and alignment unchanged until discard.
// Chromium's dotted ring is one 160° stroke and four 25° strokes, each
// separated by 20°. The icon and stroke both fit inside the original row.
export function InactiveIcon({
  inactive,
  size = 16,
  children,
}: {
  inactive: boolean
  size?: number
  children: ReactNode
}) {
  if (!inactive) return children
  const diameter = size + 4
  return (
    <span className="inactive-site-icon" aria-hidden style={{ width: size, height: size }}>
      <span className="inactive-site-art" style={{ scale: (size - 2) / size }}>
        {children}
      </span>
      <svg width={diameter} height={diameter} fill="none">
        <circle
          cx="50%"
          cy="50%"
          r={(diameter - 1.5) / 2}
          stroke="currentColor"
          strokeWidth="1.5"
          pathLength="360"
          strokeLinecap="round"
          strokeDasharray="160 20 25 20 25 20 25 20 25 20"
          transform={`rotate(100 ${diameter / 2} ${diameter / 2})`}
        />
      </svg>
    </span>
  )
}
