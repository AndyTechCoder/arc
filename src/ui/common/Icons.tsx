import { useId, type SVGProps } from 'react'
import { FileText, Globe, NotebookPen, PenTool, SquarePlay } from 'lucide-react'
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
export const SiteIcon = (props: Shape) => (
  <Symbol {...props}>
    <rect x="2.1" y="2.1" width="15.8" height="15.8" rx="4.1" />
    <path d="M5.2 7.6h4m2.7 0h2.9M5.2 12.5h2m2.7 0h4.9" strokeWidth="1.4" />
    <circle cx="10.8" cy="7.6" r="1.46" strokeWidth="1.25" />
    <circle cx="8.7" cy="12.5" r="1.46" strokeWidth="1.25" />
  </Symbol>
)
export const LibraryIcon = (props: Shape) => (
  <Symbol {...props} stroke="none" fill="currentColor">
    <path
      fillRule="evenodd"
      d="M3.4 10.1c0-.52.41-.93.93-.93h11.34c.52 0 .93.41.93.93v5.47a2.8 2.8 0 0 1-2.8 2.8H6.2a2.8 2.8 0 0 1-2.8-2.8zm4.5 1.75c0 .5.41.84.86.84h2.48a.84.84 0 1 0 0-1.68H8.76a.86.86 0 0 0-.86.84Z"
    />
    <path d="M2.35 7.5a1.55 1.55 0 0 1 .64-2.92l2.15-.16.92-2.6a.84.84 0 0 1 1.4-.24l1.86 2.24 2.72.5c.66.14.76.8.43 1.24l-1.54 1.56zm11.13-.24.91-2.1c.22-.57.91-.77 1.4-.44l2.46 1.73a.64.64 0 0 1-.3 1.16z" />
    <circle cx="12.8" cy="1.86" r="1.25" />
  </Symbol>
)
interface FolderProps {
  icon?: string
  open?: boolean
  preview?: boolean
  size?: number
}
export function FolderIcon({ open = false, preview = false, size = 16, icon }: FolderProps) {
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
      </svg>
      {symbol && (
        <span className="folder-front folder-symbol">
          <span style={{ maskImage: 'url("' + glyphImage(symbol) + '")' }} />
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
  if (url.startsWith('arc://easel/')) return <PenTool size={size} />
  if (url.startsWith('arc://note/')) return <NotebookPen size={size} />
  if (url === 'arc://welcome')
    return <span className="welcome-icon" style={{ width: size, height: size }} />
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
