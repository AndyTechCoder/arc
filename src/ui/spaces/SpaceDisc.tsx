import { useUI } from '../store'

export function SpaceDisc({ edge = false }: { edge?: boolean }) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  return (
    <span aria-hidden className={'space-disc' + (dark ? ' night' : '')}>
      {edge && (
        <span className="disc-face">
          <svg viewBox="0 0 30 30" width="30" height="30" fill="none">
            <path pathLength="1" d="M15 1.25a13.75 13.75 0 1 0 0 27.5a13.75 13.75 0 1 0 0-27.5" />
          </svg>
        </span>
      )}
      <span className="disc-back" />
    </span>
  )
}

export function NewSpaceEdge({ exiting = false }: { exiting?: boolean }) {
  return (
    <div className={'new-space-edge' + (exiting ? ' full exiting' : '')} aria-hidden>
      <div className="edge-glow" />
      <div className="edge-progress">
        <SpaceDisc edge />
      </div>
    </div>
  )
}
