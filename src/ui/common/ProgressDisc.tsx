import { TriangleAlert } from 'lucide-react'
import type { Download } from '../../shared/types'
import { downloadFraction } from '../../shared/downloads'

// The compact and expanded indicators use a shared 24 pt drawing. Leave
// the ring open while Chromium finishes a transfer with all bytes received.
export function ProgressDisc({ file }: { file: Download }) {
  if (file.state === 'blocked')
    return <TriangleAlert size={20} color="#613200" fill="#ffbd36" strokeWidth={2} aria-hidden />
  const amount = downloadFraction(file)
  const paused = file.state === 'paused'
  return (
    <svg
      className={'download-ring' + (amount === undefined && !paused ? ' indefinite' : '')}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden
    >
      <circle cx="12" cy="12" r="11.5" fill="#b6b6fd" />
      <circle cx="12" cy="12" r="9.5" fill="#eeeefe" />
      <circle
        className="transfer-fraction"
        cx="12"
        cy="12"
        r="10.5"
        fill="none"
        stroke="#252adc"
        strokeWidth="3"
        pathLength="1"
        strokeDasharray="1"
        strokeDashoffset={1 - (amount ?? 0.25)}
        transform="rotate(-90 12 12)"
      />
      <circle cx="12" cy="12" r="8.95" fill="#eeeefe" />
      {paused ? (
        <path fill="#181951" d="M9 8h2v8H9zm4 0h2v8h-2z" />
      ) : (
        <path
          d="M12 8v8m-3.4-3.2L12 16.2l3.4-3.4"
          stroke="#1c235f"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      )}
    </svg>
  )
}
