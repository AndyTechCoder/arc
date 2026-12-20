import type { CSSProperties } from 'react'
import { springTiming } from '../../shared/spring'
import { useUI } from '../store'

const feedback = {
  '--disc-fill': springTiming(0.245, 1, 0.32),
  '--disc-clear': springTiming(0.32, 0.81, 0.26),
} as CSSProperties

export function SpaceDisc({ edge = false }: { edge?: boolean }) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  return (
    <span aria-hidden className={'space-disc' + (dark ? ' night' : '')}>
      {edge && (
        <svg viewBox="0 0 30 30" width="30" height="30" fill="none">
          <circle
            cx="15"
            cy="15"
            r="13.75"
            pathLength="1"
            transform="rotate(-90 15 15) translate(0 30) scale(1 -1)"
          />
        </svg>
      )}
    </span>
  )
}

export function NewSpaceEdge({ exiting = false }: { exiting?: boolean }) {
  return (
    <div className={'new-space-edge' + (exiting ? ' full exiting' : '')} style={feedback} aria-hidden>
      <div className="edge-glow" />
      <div className="edge-progress">
        <SpaceDisc edge />
      </div>
    </div>
  )
}
