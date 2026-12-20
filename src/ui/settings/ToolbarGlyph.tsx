import { SystemSymbol } from '../common/SystemSymbol'
import { MaxGlyph } from './MaxArt'

// Each symbol has its own optical width inside the same 24 pt cell.
const cog = Array.from({ length: 8 }, (_, i) =>
  [-22.5, -13, -9, 9, 13, 22.5].map((a, j) => {
    const angle = ((45 * i + a) * Math.PI) / 180
    const r = j === 2 || j === 3 ? 8.85 : 6.45
    return [12 + r * Math.cos(angle), 12.35 + r * Math.sin(angle)].map((n) => n.toFixed(3)).join(',')
  }),
)
  .flat()
  .join(' ')

const symbols = {
  Account: (
    <>
      <rect x="2.45" y="4.9" width="19.1" height="14.8" rx="1.9" strokeWidth="1.8" />
      <path
        d="M5 9a1.2 1.2 0 0 1 1.2-1.2h4.75A1.2 1.2 0 0 1 12.15 9v4.9a1.2 1.2 0 0 1-1.2 1.2H6.2A1.2 1.2 0 0 1 5 13.9Zm2.43 1.6a1.13 1.13 0 1 0 2.26 0 1.13 1.13 0 1 0-2.26 0ZM6.2 14h4.7c0-2.21-4.7-2.21-4.7 0Z"
        stroke="none"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        strokeWidth=".86"
        d="M18.07 14.9a3.17 3.17 0 0 1-4.8-2.88c0-4.3 6.39-4.16 6.39-.07 0 2.1-2.27 2.23-2.27.94v-2.07m0 .56c-1.9-2.55-3.33 2.36-1.05 2.08.73-.05.98-.6 1.05-1.18"
      />
    </>
  ),
  General: (
    <g strokeWidth="1.5">
      <polygon points={cog} />
      <circle cx="12" cy="12.35" r="2.95" />
    </g>
  ),
  Profiles: (
    <>
      <ellipse cx="12" cy="8.3" rx="3.1" ry="3.5" />
      <path d="M6 19.7q-1.4 0-.8-1.72C7.3 13 16.6 13 18.8 18q.55 1.7-.83 1.7Z" />
    </>
  ),
  Links: (
    <g strokeWidth="1.93">
      <path d="M6 16.45H4.2q-2.35 0-2.35-2.25V6.45q0-2.25 2.4-2.25h11.1q2.45 0 2.45 2.25v2" />
      <rect x="6.36" y="8.48" width="15.84" height="12.05" rx="2.15" />
      <path d="M9.4 11.5h.1m2.46 0h.1m2.46 0h.1" strokeWidth="1.4" />
    </g>
  ),
  Shortcuts: (
    <>
      <rect x="1.75" y="6.15" width="20.5" height="12.4" rx="1.65" strokeWidth="1.82" />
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
    <g strokeWidth="1.5">
      <path d="m10.52 4.92-3.04 6.02M5.93 14.23l-1.46 3.02a1.86 1.86 0 0 0 3.39 1.53l1.24-2.47m1-2 2.1-4.31 4.25 8.83a1.91 1.91 0 0 0 3.4-1.72L13.86 4.88a1.87 1.87 0 0 0-3.34.04Z" />
      <path d="M13.28 13.27A8.55 8.55 0 0 1 5.2 9.87a1.79 1.79 0 0 0-2.89 2.1q4.23 5.94 12.55 4.78m3.82-2.04a12.8 12.8 0 0 0 3.2-5.22 1.79 1.79 0 0 0-3.36-1.22q-.86 2.19-1.65 2.96" />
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
  if (name === 'Account' || name === 'Icon') return glyph
  return <SystemSymbol name={`settings${name}`}>{glyph}</SystemSymbol>
}
