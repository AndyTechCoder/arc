import { X } from 'lucide-react'
import { cancelInstant, type BrowserState } from '../store'
import { startInstant } from '../command/instant'

export function Flower({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M8 8 C-1 -2 16 -2 8 8 C18 0 18 16 8 8 C16 18 0 18 8 8 C-2 16 -2 0 8 8Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  )
}
export function InstantRow({
  job,
  current,
}: {
  job: NonNullable<BrowserState['instant']>
  current: boolean
}) {
  return (
    <div
      className={'side-row instant-result' + (current ? ' current' : '') + (job.failed ? ' failed' : '')}
      data-item={job.ticket}
    >
      <span className="row-icon">
        <Flower />
      </span>
      {job.failed ? (
        <button className="row-title truncate" title="Try Again" onClick={() => startInstant(job.query)}>
          Oops, something went wrong.
        </button>
      ) : (
        <span className="row-title truncate" role="status">
          Searching the web for you…
        </span>
      )}
      <button
        className="row-close"
        aria-label={job.failed ? 'Dismiss search' : 'Cancel search'}
        onClick={cancelInstant}
      >
        <X size={13} strokeWidth={2.25} />
      </button>
    </div>
  )
}
