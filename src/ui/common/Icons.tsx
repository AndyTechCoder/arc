import { logoGithub } from 'ionicons/icons'
import { useId, type SVGProps } from 'react'
import { FileText, Globe, NotebookPen, SquarePlay } from 'lucide-react'
import { SymbolMark, glyphImage } from './SymbolMark'
import { symbolName } from '../../shared/symbols'
import { hostOf } from '../../shared/urls'

type Shape = SVGProps<SVGSVGElement> & { size?: number }
function Symbol({ children, size = 18, ...props }: Shape) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.63"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export const SidebarIcon = (props: Shape) => (
  <Symbol {...props}>
    <rect x="1.1" y="3.1" width="17.8" height="13.8" rx="2.1" />
    <path d="M7.1 3.5v13M3.8 6.1h.65M3.8 8.3h.65M3.8 10.5h.65" strokeWidth="1.35" />
  </Symbol>
)
export const BackIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M16.6 10H3.25m5.55-5.7L3.1 10l5.7 5.7" />
  </Symbol>
)
export const ForwardIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M3.4 10h13.35M11.2 4.3l5.7 5.7-5.7 5.7" />
  </Symbol>
)
export const ReloadIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M13.3 4.1a6.95 6.95 0 1 0 3.65 6.1M10.4 1l3.1 3.1-3.1 3.1" />
  </Symbol>
)
export const IgnoreCacheIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M11.15 4.1a6.35 6.35 0 1 0 5.73 6.32M8.2 1.1l3 3-3 3m4.2-6 3 3-3 3" />
  </Symbol>
)
export const SiteIcon = (props: Shape) => (
  <Symbol {...props}>
    <rect x="2.1" y="2.1" width="15.8" height="15.8" rx="4.1" />
    <path d="M5.2 7.6h4m2.7 0h2.9M5.2 12.5h2m2.7 0h4.9" strokeWidth="1.4" />
    <circle cx="10.8" cy="7.6" r="1.46" strokeWidth="1.25" />
    <circle cx="8.7" cy="12.5" r="1.46" strokeWidth="1.25" />
  </Symbol>
)
export function LibraryIcon({ size = 32, ...props }: Shape) {
  const clip = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden {...props}>
      <defs>
        <clipPath id={clip}>
          <rect width="32" height="14.5" />
        </clipPath>
        <linearGradient
          className="library-light-gradient"
          id={clip + '-light'}
          x1="0"
          x2="0"
          y1="0"
          y2="1"
        >
          <stop offset="0" stopColor="currentColor" stopOpacity="0" />
          <stop offset=".22" stopColor="currentColor" stopOpacity=".10" />
          <stop offset=".63" stopColor="currentColor" stopOpacity=".34" />
          <stop offset=".74" stopColor="currentColor" stopOpacity=".29" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="library-pieces">
        <path className="library-light" fill={'url(#' + clip + '-light)'} d="M5 3h22l-5.55 17h-10.9Z" />
        <g className="library-figures" clipPath={'url(#' + clip + ')'}>
          <path
            className="library-star"
            stroke="currentColor"
            strokeWidth=".65"
            strokeLinejoin="round"
            d="M0-4.4 1.48-2.03 4.19-1.36 2.39.78 2.59 3.57 0 2.5-2.59 3.57-2.39.78-4.19-1.36-1.48-2.03Z"
          />
          <g className="library-dot">
            <circle r=".95" />
          </g>
          <g className="library-triangle">
            <path
              d="M0-1.93 1.68.97H-1.68Z"
              stroke="currentColor"
              strokeWidth=".52"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </g>
      <path
        className="library-box"
        fillRule="evenodd"
        d="M10 16.5q0-.5.5-.5h11q.5 0 .5.5v6a2.5 2.5 0 0 1-2.5 2.5h-7a2.5 2.5 0 0 1-2.5-2.5zM15 17a1 1 0 0 0 0 2h2a1 1 0 0 0 0-2z"
      />
    </svg>
  )
}
const githubMask =
  'data:image/svg+xml,' + encodeURIComponent(logoGithub.slice(logoGithub.indexOf(',') + 1))
export function GithubMark({ size = 16 }: { size?: number }) {
  return (
    <span
      className="symbol-mark"
      aria-hidden
      style={{ width: size, height: size, maskImage: 'url("' + githubMask + '")' }}
    />
  )
}
interface FolderProps {
  peeked?: boolean
  github?: boolean
  icon?: string
  open?: boolean
  preview?: boolean
  size?: number
}
export function FolderIcon({
  open = false,
  preview = false,
  size = 16,
  icon,
  github,
  peeked,
}: FolderProps) {
  const fill = useId()
  const symbol = symbolName(icon)
  return (
    <span
      className={'folder-glyph' + (open ? ' expanded' : preview ? ' previewed' : '')}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 16 16" className="folder-back">
        <defs>
          <linearGradient id={fill + 'b'} x1="0" y1="0" x2=".6" y2="1">
            <stop stopOpacity={0} />
            <stop offset="1" stopOpacity=".36" />
          </linearGradient>
        </defs>
        <path
          d="M2.5.5H6q.6 0 1.05.4L8.7 2.2q.45.3 1 .3h3.8q2 0 2 2v9q0 2-2 2h-11q-2 0-2-2v-11q0-2 2-2Z"
          fill="var(--tone-mid)"
        />
        <path
          className="folder-shade"
          d="M2.5.5H6q.6 0 1.05.4L8.7 2.2q.45.3 1 .3h3.8q2 0 2 2v9q0 2-2 2h-11q-2 0-2-2v-11q0-2 2-2Z"
          fill={'url(#' + fill + 'b)'}
          stroke="none"
        />
      </svg>
      <svg viewBox="0 0 16 16" className="folder-front">
        <defs>
          <linearGradient id={fill + 'f'} x1=".1" y1="0" x2=".9" y2="1">
            <stop stopOpacity={0} />
            <stop offset="1" stopOpacity=".15" />
          </linearGradient>
        </defs>
        <rect x=".5" y="4.5" width="15" height="11" rx="2" fill="var(--folder-front)" />
        <rect
          className="folder-shade"
          x=".5"
          y="4.5"
          width="15"
          height="11"
          rx="2"
          fill={'url(#' + fill + 'f)'}
          stroke="none"
        />
        {peeked && !symbol && !github && (
          <g className="folder-dots" fill="currentColor" stroke="none">
            <circle cx="4" cy="10" r="1" />
            <circle cx="8" cy="10" r="1" />
            <circle cx="12" cy="10" r="1" />
          </g>
        )}
      </svg>
      {(symbol || github) && (
        <span className="folder-front folder-symbol">
          <span style={{ maskImage: 'url("' + (symbol ? glyphImage(symbol) : githubMask) + '")' }} />
        </span>
      )}
    </span>
  )
}
export function ArchiveIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="m2.75 2.75 8.5 8.5m0-8.5-8.5 8.5" />
    </svg>
  )
}
export const PlusIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M10 3v14M3 10h14" strokeWidth="1.95" />
  </Symbol>
)
export const AddSpaceIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M6 15.5H4.6a1.8 1.8 0 0 1-1.5-1.65L1.8 4.4a1.8 1.8 0 0 1 1.47-2l7.08-1.1c1.1-.16 1.9.4 2.05 1.53l.2 1.9" />
    <rect x="6.3" y="5.1" width="11.6" height="13.5" rx="1.9" />
    <path d="M12.1 9v5.6M9.3 11.8h5.6" />
  </Symbol>
)
export const EaselIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M1.7 11.7C6.6 6.3 12.65.8 14.1 2.8c1.8 2.44-9.8 11.25-7.03 12.95 1.87 1.2 8.38-7.05 9.72-5.48 1.41 1.63-4.48 6.27-2.5 6.92.71.23 2.59-1.1 3.95-2.16" />
  </Symbol>
)
export const BoostIcon = (props: Shape) => (
  <Symbol {...props} strokeWidth="1.3">
    <path d="m10 1.2 1.83 4.5 4.52-2.12-1.76 4.7 4.21 1.8-4.47 1.72L16 16.2l-4.28-1.75L10 18.8l-1.8-4.35-4.37 1.93 1.89-4.63L1.2 10l4.4-1.8-1.95-4.68 4.5 2.12z" />
  </Symbol>
)

export function AppMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path
        d="M7 32 17 8c1-2.5 5-2.5 6 0l10 24"
        stroke="#ff494c"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M5 17c3 1 7 9 16 9 7 0 12-6 14-10"
        stroke="#195bff"
        strokeLinecap="round"
        strokeWidth="7"
      />
      <path d="M20 6c2 0 3 2 4 5l3 7" stroke="#ff494c" strokeWidth="8" strokeLinecap="round" />
      <circle cx="20" cy="7" r="4.5" fill="#ffb23b" />
    </svg>
  )
}

export function Favicon({
  url,
  favicon,
  icon,
  size = 16,
}: {
  url: string
  favicon?: string
  icon?: string
  size?: number
}) {
  if (icon)
    return (
      <span className="item-emoji" style={{ fontSize: size, width: size, height: size }}>
        <SymbolMark icon={icon} size={size} />
      </span>
    )
  if (favicon?.startsWith('data:image/'))
    return <img alt="" className="favicon" src={favicon} width={size} height={size} draggable={false} />
  if (url.startsWith('arc://easel/')) return <EaselIcon size={size} />
  if (url.startsWith('arc://note/')) return <NotebookPen size={size} />
  if (url === 'arc://welcome')
    return <span className="welcome-icon" style={{ width: size, height: size }} />
  if (url.startsWith('arc-file://'))
    return /\.(?:webm|mp4|m4v|mov|ogv)(?:#|$)/i.test(url) ? (
      <SquarePlay size={size} strokeWidth={1.65} />
    ) : (
      <FileText size={size} strokeWidth={1.65} />
    )
  if (url === 'arc://shortcuts') return <FileText size={size} />
  if (url.startsWith('arc://')) return <AppMark size={size} />
  const host = hostOf(url)
  if (host === 'youtube.com')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x=".6" y="4" width="22.8" height="16" rx="4.5" fill="#f00" />
        <path d="m10 8 6.4 4-6.4 4z" fill="white" />
      </svg>
    )
  if (host === 'calendar.google.com')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path fill="#fff" d="M1 1h22v21H1z" />
        <path d="M5 2h15v4H5z" fill="#4285f4" />
        <path d="M2 2h4v20H2z" fill="#1967d2" />
        <path d="M6 18h12v4H6z" fill="#34a853" />
        <path d="M18 6h4v12h-4z" fill="#fbbc04" />
        <path d="M18 18h4l-4 4z" fill="#ea4335" />
        <path d="M18 2h4v4h-4z" fill="#188038" />
        <text
          x="12"
          y="15.3"
          fill="#346edb"
          textAnchor="middle"
          fontFamily="Arial"
          fontSize="9"
          fontWeight="bold"
        >
          {new Date().getDate()}
        </text>
      </svg>
    )
  if (host === 'mail.google.com')
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path d="M3 7v12h18V7" fill="white" />
        <path d="M2.5 7v13" stroke="#4285f4" strokeWidth="4.5" />
        <path d="M21.5 7v13" stroke="#34a853" strokeWidth="4.5" />
        <path
          d="M2.5 6 12 13l9.5-7"
          fill="none"
          stroke="#ea4335"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
      </svg>
    )
  if (host === 'music.youtube.com') return <SquarePlay color="#f00" size={size} />
  return <Globe size={size} strokeWidth={1.7} opacity={0.74} />
}
