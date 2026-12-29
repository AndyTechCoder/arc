import { SystemSymbol } from '../common/SystemSymbol'
import { MaxGlyph } from './MaxArt'

// Each symbol has its own optical width inside the same 24 pt cell.
const cog = Array.from({ length: 8 }, (_, i) =>
  [-22.5, -17, -9, 9, 17, 22.5].map((a, j) => {
    const angle = ((45 * i + a) * Math.PI) / 180
    const r = j === 2 || j === 3 ? 8.89 : 6.58
    return [12.05 + r * Math.cos(angle), 12.48 + r * Math.sin(angle)].map((n) => n.toFixed(3)).join(',')
  }),
)
  .flat()
  .join(' ')

const symbols = {
  Account: (
    <>
      <rect x="2.38" y="4.96" width="19.07" height="14.66" rx="1.88" strokeWidth="1.78" />
      <path
        d="M4.42 9.91Q4.42 8.73 5.61 8.73H10.37Q11.55 8.73 11.55 9.91V14.71Q11.55 15.9 10.37 15.9H5.61Q4.42 15.9 4.42 14.71ZM6.65 11.43a1.34 1.48 0 1 0 2.68 0 1.34 1.48 0 1 0-2.68 0ZM5.49 15.02h5c0-1.91-5-1.91-5 0Z"
        stroke="none"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        strokeWidth=".84"
        d="M17.58 15.2A3.17 3.17 0 0 1 12.87 12.31C12.87 8.02 19.03 8.14 19.03 12.25C19.03 14.3 17.12 14.36 17.12 13.07V11.18M17.12 11.58C15.22 9.03 13.88 13.94 16.07 13.68C16.8 13.62 17.1 13.08 17.12 12.48"
      />
    </>
  ),
  General: (
    <g strokeWidth="1.53">
      <polygon points={cog} />
      <circle cx="12.05" cy="12.48" r="2.56" />
    </g>
  ),
  Profiles: (
    <>
      <ellipse cx="12" cy="8.3" rx="3.1" ry="3.5" />
      <path d="M6 19.7q-1.4 0-.8-1.72C7.3 13 16.6 13 18.8 18q.55 1.7-.83 1.7Z" />
    </>
  ),
  Links: (
    <g strokeWidth="1.77">
      <path d="M6 16.45H4.2q-2.35 0-2.35-2.25V6.45q0-2.25 2.4-2.25h11.1q2.45 0 2.45 2.25v2" />
      <rect x="6.36" y="8.48" width="15.84" height="12.05" rx="2.15" />
      <path d="M9.4 11.5h.1m2.46 0h.1m2.46 0h.1" strokeWidth="1.4" />
    </g>
  ),
  Shortcuts: (
    <>
      <rect x="1.75" y="6.15" width="20.5" height="12.4" rx="1.65" strokeWidth="1.86" />
      <g fill="currentColor" stroke="none">
        {Array.from({ length: 18 }, (_, i) =>
          i > 12 && i < 17 ? null : (
            <rect
              key={i}
              x={4 + (i % 6) * 2.9}
              y={8.65 + 2.96 * Math.floor(i / 6)}
              width="1.48"
              height="1.48"
              rx=".36"
            />
          ),
        )}
        <rect x="6.9" y="14.57" width="10.23" height="1.48" rx=".36" />
      </g>
    </>
  ),
  Icon: (
    <g strokeWidth="1.49">
      <path d="M6.74 11.32 9.67 5.04a2.08 2.08 0 0 1 3.76 0l6.03 12.69a2.1 2.1 0 0 1-3.8 1.8L11.56 10.36 10.09 13.5" />
      <path d="M4.84 15.21 3.62 17.76a2.1 2.1 0 0 0 3.8 1.8l1-2.27" />
      <path d="M13.06 13.81C10.14 14.24 7.26 12.87 5.71 10.18a2.08 2.08 0 0 0-3.61 2.08C4.56 16.77 9.78 18.93 14.9 17.56" />
      <path d="M16.09 10.65Q17.38 9.75 18.07 8.14a2.08 2.08 0 1 1 3.92 1.4Q20.97 12.8 18.03 14.68" />
    </g>
  ),
  Advanced: (
    <g strokeWidth="1.45">
      <path d="M3.7 6.8h10.1m3.45 0h3.07M3.7 12.14h3.25m3.44 0h9.93M3.7 17.6h9.95m3.44 0h3.23" />
      <circle cx="15.5" cy="6.8" r="1.65" />
      <circle cx="8.7" cy="12.14" r="1.65" />
      <circle cx="15.36" cy="17.6" r="1.65" />
    </g>
  ),
}
export function ToolbarGlyph({ name }: { name: keyof typeof symbols | 'Max' }) {
  if (name === 'Max') return <MaxGlyph />
  const glyph = (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      {symbols[name]}
    </svg>
  )
  // macwindow.on.rectangle has a filled title bar on some Macs. Arc's
  // Links icon uses an outline with three independent dots at both scales.
  if (name === 'Account' || name === 'Icon' || name === 'Links') return glyph
  // CSS can switch artwork in the same paint as a change of display
  // scale. Keep the vector when this Mac lacks a particular symbol.
  return (
    <>
      <SystemSymbol name={`settings${name}`}>{null}</SystemSymbol>
      {glyph}
    </>
  )
}
