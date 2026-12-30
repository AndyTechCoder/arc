// The Settings rail uses Chromium’s compact 20-point silhouettes. Keep the
// artwork in the central 18 points so labels line up with the other WebUIs.
import type { SettingsRoute } from '../../shared/browserSettings'

export const sections = [
  '',
  'autofill',
  'privacy',
  'performance',
  'ai',
  'appearance',
  'search',
  'defaultBrowser',
  'languages',
  'downloads',
  'accessibility',
  'system',
  'reset',
  'extensions',
  'help',
] as const satisfies readonly (SettingsRoute | 'extensions')[]

type Section = (typeof sections)[number]
const ink = 'currentColor'
const glyphs = {
  '': (
    <>
      <circle cx="10" cy="7" r="2.25" />
      <path d="M4.75 15.25v-1.08c0-1.16 2.98-2.42 5.25-2.42s5.25 1.26 5.25 2.42v1.08z" />
    </>
  ),
  autofill: (
    <>
      <path d="M9.96 8.75h8.29v5.5h-4v-3H9.96a4.23 4.23 0 1 1 0-2.5z" />
      <circle cx="6" cy="10" r="2" fill={ink} stroke="none" />
    </>
  ),
  privacy: (
    <>
      <path d="M10 2.7 16 5v4.22c0 3.64-2.62 6.85-6 8.04-3.38-1.19-6-4.4-6-8.04V5Z" />
      <path d="M10 3v7h6V5zm0 7H4c.52 3.38 2.9 6.36 6 7.24z" fill={ink} stroke="none" />
    </>
  ),
  performance: (
    <>
      <path d="M13.04 5.44A7.24 7.24 0 0 0 3.6 14.92c.12.22.43.33.68.33h11.44c.25 0 .56-.11.68-.33a7.24 7.24 0 0 0 .24-6.18" />
      <path d="M15.18 6.13 10.96 12c-1.85 2-4.04-.37-2.04-2.04Z" fill={ink} stroke="none" />
    </>
  ),
  ai: (
    <path
      d="M7 6.1 12 11 7 16 2 11Zm8.5-5.3L16.95 3l2.25 1.4-2.25 1.45-1.45 2.2-1.43-2.2-2.26-1.45L14.07 3Zm-2.7 13 2.2 2.17-2.2 2.2-2.21-2.2Z"
      fill={ink}
      stroke="none"
    />
  ),
  appearance: (
    <>
      <path d="M10 17.25a7.25 7.25 0 1 1 7.25-7.5c0 2.17-1.49 3.52-3.41 3.52h-1.42c-1.35 0-1.82 1.03-1.33 1.94.54 1.04.12 2.04-1.09 2.04Z" />
      {[
        [5.5, 9.5],
        [7.55, 6.5],
        [12.45, 6.5],
        [14.5, 9.5],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="1.2" fill={ink} stroke="none" />
      ))}
    </>
  ),
  search: (
    <>
      <circle cx="8" cy="8" r="4.25" />
      <path d="m11.25 11.25 5.15 5.15" />
    </>
  ),
  defaultBrowser: (
    <>
      <rect x="2.75" y="4.75" width="14.5" height="10.5" rx=".8" />
      <path d="M3 6.6h14" />
    </>
  ),
  languages: (
    <>
      <path d="M1.5 4.75h12m-6-2.75v2.75M10.89 5c-.95 3.73-3.91 6.55-8 10.18M4.6 7.32c1.65 2.68 3.72 4.87 5.32 6.37M11.1 17.75l3.36-9h.18l3.36 9m-5.77-3h4.67" />
    </>
  ),
  downloads: (
    <path d="M10 3.4v8.4m-3.34-3.2L10 12l3.34-3.4M4.75 13.25v1.42c0 .41.21.58.65.58h9.2c.44 0 .65-.17.65-.58v-1.42" />
  ),
  accessibility: (
    <>
      <circle cx="10" cy="3.67" r="1.55" fill={ink} stroke="none" />
      <path d="M3 7.5h14m-8.48 0v10m2.96 0v-10" />
      <path d="M8.68 7.7h2.64v5.68H8.68z" fill={ink} stroke="none" />
    </>
  ),
  system: (
    <path d="M6.58 4.28a4.15 4.15 0 0 1 5.1 5.32l4.01 4a1.43 1.43 0 0 1-2.04 2.02l-4.03-4A4.1 4.1 0 0 1 4.3 6.41L6.99 9.1l1.98-1.98Z" />
  ),
  reset: (
    <>
      <path d="m10.04 3.49-1.86 2.1 1.86 2.15M8.34 5.59c7.75-1.45 9.14 8.63 3.03 10.59M5.74 7.47a5.34 5.34 0 0 0 2.85 8.71" />
    </>
  ),
  extensions: (
    <>
      <path d="M3.75 3.75h12.5v12.5H3.75V12.6a2.59 2.59 0 0 0 0-5.2z" />
      <path d="M8 4a2 2 0 0 1 4 0zM16 8a2 2 0 0 1 0 4z" stroke="none" fill={ink} />
    </>
  ),
  help: (
    <>
      <circle cx="10" cy="10" r="2.85" fill={ink} stroke="none" />
      <path
        d="M3.91 4.83a8 8 0 0 1 12.66.75H10A4.42 4.42 0 0 0 5.97 8.13ZM2.9 6.28l3.24 5.94a4.43 4.43 0 0 0 4.44 2.2l-1.99 3.44A8 8 0 0 1 2.9 6.28M17.53 7.27A8 8 0 0 1 10.38 18l3.45-5.74a4.43 4.43 0 0 0-.28-4.99Z"
        fill={ink}
        stroke="none"
      />
    </>
  ),
} satisfies Record<Section, React.ReactNode>

export function SectionIcon({ section }: { section: Section }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="1 1 18 18"
      aria-hidden="true"
      fill="none"
      stroke={ink}
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      {glyphs[section]}
    </svg>
  )
}

export function OutboundIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke={ink}
      strokeWidth="1.5"
    >
      <path d="M8 1.75H2.44c-.46 0-.69.2-.69.69v11.12c0 .49.23.69.69.69h11.12c.46 0 .69-.2.69-.69V8M9.75 1.75h4.5v4.5M14 2 6 10" />
    </svg>
  )
}
