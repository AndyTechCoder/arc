import { logoGithub } from 'ionicons/icons'
import { useId, type ReactNode, type SVGProps } from 'react'
import { FileText, Globe, NotebookPen, SquarePlay } from 'lucide-react'
import { MacMark, SymbolMark, glyphImage } from './SymbolMark'
import { macSymbolName, symbolName } from '../../shared/symbols'
import { hostOf } from '../../shared/urls'
import { webUIIcon } from './webUIIcon'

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
  <Symbol className="nav-glyph" {...props}>
    <rect x="1.76" y="3.14" width="17" height="12.99" rx="2.54" strokeWidth="1.5" />
    <path d="M7.93 3.54v12.19" strokeWidth="1.45" />
    <path d="M4.35 6.27H5.4m-1.05 2.1H5.4m-1.05 2.1H5.4" strokeWidth="1.19" />
  </Symbol>
)
export const BackIcon = (props: Shape) => (
  <Symbol className="nav-glyph" {...props}>
    <path d="M4.43 9.94H16.66M8.93 4.85 3.78 9.94l5.15 5.09" strokeWidth="1.67" />
  </Symbol>
)
export const ForwardIcon = (props: Shape) => (
  <Symbol className="nav-glyph" {...props}>
    <path d="M4.02 9.94H16.37M11.77 4.84 17.02 9.94l-5.25 5.1" strokeWidth="1.65" />
  </Symbol>
)
export const ReloadIcon = (props: Shape) => (
  <Symbol className="nav-glyph" {...props}>
    <path d="M16.26 11.32A6.26 6.26 0 1 1 12.25 5.18" strokeWidth="1.51" />
    <path d="M9.91 1.92l3.02 3.16-3.02 3.16" strokeWidth="1.57" />
  </Symbol>
)
export const IgnoreCacheIcon = (props: Shape) => (
  <Symbol className="nav-glyph" {...props}>
    <path d="M15.9 11.55a6.35 6.35 0 1 1-4-5.9" strokeWidth="1.55" />
    <path d="M9.22 2.12l3.12 3.19-3.12 3.18M12.93 2.12l3.12 3.19-3.12 3.18" strokeWidth="1.55" />
  </Symbol>
)
export const LinkIcon = (props: Shape) => {
  // Two open ends cross the space inside the opposing link. The visual
  // center sits just below the grid line shared by the toolbar buttons.
  const link = 'M4.3.48 5.66-.88A3.38 3.38 0 0 0 .88-5.66L-1.56-3.22A3.38 3.38 0 0 0-.31 2.35'
  return (
    <Symbol strokeWidth={1.4} {...props}>
      <g transform="translate(10.07 10.35)">
        <path d={link} />
        <path d={link} transform="rotate(180)" />
      </g>
    </Symbol>
  )
}
export function SiteIcon({ boosted, ...props }: Shape & { boosted?: boolean }) {
  const id = useId()
  const sliders = (
    <g transform="translate(10.3 10.13)" stroke={boosted ? 'black' : undefined}>
      <path d="M-3.65-2.1H.2m2.4 0h1.05M-3.65 2.1h1.05m2.4 0h3.85" strokeWidth="1.16" />
      <circle cx="1.4" cy="-2.1" r="1.2" strokeWidth="1.04" />
      <circle cx="-1.4" cy="2.1" r="1.2" strokeWidth="1.04" />
    </g>
  )
  if (!boosted)
    return (
      <Symbol strokeWidth={1.27} {...props}>
        <rect x="2.96" y="2.79" width="14.68" height="14.68" rx="3.91" />
        {sliders}
      </Symbol>
    )
  return (
    <Symbol className="boosted-site" {...props}>
      <mask id={id}>
        <rect width="20" height="20" fill="white" stroke="none" />
        {sliders}
      </mask>
      <g fill="currentColor" stroke="none">
        <rect x="2.325" y="2.155" width="15.95" height="15.95" rx="4.545" mask={`url(#${id})`} />
        {[
          [0.3, 2],
          [20.3, 18],
          [20.3, 2],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <path
              className="boost-glint"
              style={{ animationDelay: `${210 + i * 170}ms` }}
              d="M0-2.5C.42-.6.6-.42 2.5 0 .6.42.42.6 0 2.5-.42.6-.6.42-2.5 0-.6-.42-.42-.6 0-2.5Z"
            />
          </g>
        ))}
      </g>
    </Symbol>
  )
}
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
      className="symbol-mark github-mark"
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
  const mac = macSymbolName(icon)
  // The rear tab and the front lip share an 18pt drawing grid. Both
  // layers rotate about the same lower edge when the folder opens.
  const back =
    'M2.5 .5H7A2 2 0 0 1 8.2 .9L9.8 2.1A2 2 0 0 0 11 2.5H15.5A2 2 0 0 1 17.5 4.5V15.5A2 2 0 0 1 15.5 17.5H2.5A2 2 0 0 1 .5 15.5V2.5A2 2 0 0 1 2.5 .5Z'
  const front = { x: 0.5, y: 4.5, width: 17, height: 13, rx: 2 }
  return (
    <span
      className={'folder-glyph' + (open ? ' expanded' : preview ? ' previewed' : '')}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 18 18" className="folder-back">
        <defs>
          <linearGradient id={fill + 'b'} x1="0" y1="0" x2=".6" y2="1">
            <stop stopOpacity={0} />
            <stop offset="1" stopOpacity=".36" />
          </linearGradient>
        </defs>
        <path d={back} fill="var(--tone-mid)" />
        <path className="folder-shade" d={back} fill={'url(#' + fill + 'b)'} stroke="none" />
      </svg>
      <svg viewBox="0 0 18 18" className="folder-front">
        <defs>
          <linearGradient id={fill + 'f'} x1=".1" y1="0" x2=".9" y2="1">
            <stop stopOpacity={0} />
            <stop offset="1" stopOpacity=".15" />
          </linearGradient>
        </defs>
        <rect {...front} fill="var(--folder-front)" />
        <rect className="folder-shade" {...front} fill={'url(#' + fill + 'f)'} stroke="none" />
        {peeked !== undefined && !symbol && !mac && !github && (
          <g
            opacity={peeked ? 1 : 0}
            className={peeked ? 'folder-dots' : undefined}
            fill="currentColor"
            stroke="none"
          >
            <circle cx="4.5" cy="11" r="1" />
            <circle cx="9" cy="11" r="1" />
            <circle cx="13.5" cy="11" r="1" />
          </g>
        )}
      </svg>
      {(symbol || mac || github) && (
        <span className="folder-front folder-symbol">
          {mac ? (
            <MacMark key={mac} name={mac} />
          ) : (
            <span style={{ maskImage: 'url("' + (symbol ? glyphImage(symbol) : githubMask) + '")' }} />
          )}
        </span>
      )}
    </span>
  )
}
export function ArchiveIcon({ keep = false }: { keep?: boolean }) {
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
      <path d={keep ? 'M1 7h12' : 'm2.75 2.75 8.5 8.5m0-8.5-8.5 8.5'} />
    </svg>
  )
}
export const PlusIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M9.81 5.41v10.3M4.73 10.56h10.16" strokeWidth="var(--new-tab-stroke, 1.81)" />
  </Symbol>
)
export const AddSpaceIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.86">
    <path d="M8.2 18.28 7.6 18.4a2.04 2.04 0 0 1-2.44-1.74L3.23 5.85a2.12 2.12 0 0 1 1.8-2.49l7.44-1.41a2.08 2.08 0 0 1 2.46 1.79l.46 2.74" />
    <rect x="8.2" y="6.45" width="11.79" height="15.31" rx="1.87" />
    <path d="M14.1 11.33v5.57M11.13 14.14h5.94" />
  </Symbol>
)
export const CreateFolderIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.76">
    <path d="M4.85 5.1h2.7c1.49 0 1.63 1.69 3.27 1.69H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H4.85a2 2 0 0 1-2-2V7.1a2 2 0 0 1 2-2Z" />
    <path d="M5.5 9.55h12.95" strokeWidth="1.26" />
  </Symbol>
)
export const CreateSplitIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.75">
    <path d="M19.75 6c-.31-.81-1.02-1-2.03-1H5.66c-1.6 0-2.24.57-2.24 2.19v9.62c0 1.62.64 2.19 2.24 2.19h12.06c1.01 0 1.72-.19 2.03-1M11.56 5v14M18 9v6M15 12h6" />
  </Symbol>
)
export const CreateTabIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.9">
    <rect x="3.42" y="5" width="16.22" height="14" rx="1.75" />
    <path d="M11.53 9v6M8.53 12h6" />
  </Symbol>
)
export const EaselIcon = (props: Shape) => (
  <Symbol {...props}>
    <path d="M1.7 11.7C6.6 6.3 12.65.8 14.1 2.8c1.8 2.44-9.8 11.25-7.03 12.95 1.87 1.2 8.38-7.05 9.72-5.48 1.41 1.63-4.48 6.27-2.5 6.92.71.23 2.59-1.1 3.95-2.16" />
  </Symbol>
)
export const CreateEaselIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.68">
    <path d="M2.81 14.61C7.19 10.36 13.95 2.84 15.87 4.68c2.6 2.53-10.51 12.12-7.11 14.19 2.63 1.59 9.02-7.66 10.72-5.73 1.31 1.49-3.54 6.29-1.58 6.98.94.32 2.14-.95 3.02-1.79" />
  </Symbol>
)
export const CreateBoostIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 24 24" strokeWidth="1.72">
    <path
      fill="currentColor"
      stroke="none"
      d="M5.28 1.83c.72 0 .58 1.87 1.23 2.44.57.51 2.34.47 2.34 1.13s-1.77.51-2.34 1.14c-.65.73-.51 2.37-1.23 2.37s-.48-1.71-1.08-2.37C3.68 5.94 1.76 6 1.76 5.4s1.92-.62 2.44-1.13c.6-.61.36-2.44 1.08-2.44Z"
    />
    <path d="m10.72 9.02 2.22-5.73a1.03 1.03 0 0 1 1.69-.38l6.58 6.78a1.43 1.43 0 0 1 0 2.07l-4.1 3.93" />
    <path
      d="M18.31 7.14c-.09 1.71-.93 3-2.49 4.39 1.45-.25 3.01-1.01 4.14-2.52Z"
      fill="currentColor"
      stroke="none"
    />
    <path d="M9.09 9.04a1.3 1.3 0 0 1 1.84 0l6.22 6.41a1.28 1.28 0 0 1 0 1.82l-.91.87a1.18 1.18 0 0 1-1.66 0l-2.2-2.2c-1.14 1.21-2.39 3.6-3.57 4.76a2.52 2.52 0 1 1-3.63-3.51c1.23-1.29 3.63-2.47 4.85-3.6L8.1 11.6a1.18 1.18 0 0 1 0-1.67Z" />
    <circle cx="7.23" cy="18.62" r=".86" fill="currentColor" stroke="none" />
  </Symbol>
)
export const BoostBrushIcon = (props: Shape) => (
  <Symbol {...props} viewBox="0 0 36 36" strokeWidth="2.4">
    <path
      stroke="none"
      fill="currentColor"
      d="M6 2.34 Q6.33 1.845 6.66 2.34 C7.34 6.38 7.34 6.38 11.33 7.06 Q11.825 7.39 11.33 7.72 C7.34 8.4 7.34 8.4 6.66 12.44 Q6.33 12.935 6 12.44 C5.32 8.4 5.32 8.4 1.33 7.72 Q0.835 7.39 1.33 7.06 C5.32 6.38 5.32 6.38 6 2.34Z"
    />
    <path d="M15.95 13.35 L18.81 4.07 Q19.41 2.47 21.14 3.92 L31.55 14.39 Q33.55 16.24 30.73 18.09 L25.07 23.83 M28.31 13.48 L25.14 16.21" />
    <path d="M15.95 13.35 Q14.7 12.01 12.65 13.86 L11.53 15.19 Q9.93 16.75 11.98 17.59 L15.1 20.85 L7.26 25.8 C3.12 29.76 10.98 37.01 14.76 29.22 L18.05 23.96 L21.66 27.2 Q22.87 28.74 24.08 27.29 L25.53 25.61 Q26.91 24.22 25.39 23.77 L15.12 13.55" />
    <circle stroke="none" fill="currentColor" cx="10.29" cy="28.52" r="1.6" />
  </Symbol>
)

// Full-page capture has a tall open frame and three compact lines. The
// text.viewfinder system symbol spaces its corners and lines differently.
export const FullPageIcon = () => (
  <svg
    width="15"
    height="18"
    viewBox="0 0 30 36"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    aria-hidden
  >
    <path
      strokeWidth="3.27"
      d="M2.37 8.49V5.07Q2.37 1.64 5.61 1.64H9.1M27.63 8.49V5.07Q27.63 1.64 24.39 1.64H20.9M27.63 27.51V30.93Q27.63 34.36 24.39 34.36H20.9M2.37 27.51V30.93Q2.37 34.36 5.61 34.36H9.1"
    />
    <path strokeWidth="2.03" d="M8.13 12.53H21.87M8.13 17.98H21.87M8.13 23.37H17.04" />
  </svg>
)

export const PortionIcon = (props: Shape) => (
  <Symbol {...props} strokeWidth="1.38">
    <path d="M3.06 5.3h1.69c1.02 0 1.44-.31 1.87-1.14l.19-.34a1.8 1.8 0 0 1 1.6-.97h3.18a1.8 1.8 0 0 1 1.6.97l.19.34c.43.83.85 1.14 1.87 1.14h1.69A2.36 2.36 0 0 1 19.3 7.66v7.16a2.36 2.36 0 0 1-2.36 2.36H3.06A2.36 2.36 0 0 1 .7 14.82V7.66A2.36 2.36 0 0 1 3.06 5.3Z" />
    <circle cx="10" cy="10.79" r="3.8" />
    <circle cx="16.2" cy="7.9" r=".85" fill="currentColor" stroke="none" />
  </Symbol>
)

// The developer bar uses smaller artwork than the Site Control Center.
// Its two adjacent capture buttons have different silhouettes.
export const PortraitIcon = () => (
  <Symbol size={20} strokeWidth="1.08">
    <rect x="2.05" y="4.05" width="15.9" height="11.9" rx="1.75" />
    <path
      fill="currentColor"
      fillOpacity=".22"
      stroke="none"
      d="M3.5 5.5h2v2h-2zm2 2h2v2h-2zm-2 2h2v2h-2zm2 2h2v2h-2zm-2 2h2v1h-2zm11-8h2v2h-2zm-2 2h2v2h-2zm2 2h2v2h-2zm-2 2h2v2h-2zm2 2h2v1h-2z"
    />
    <path
      stroke="none"
      fill="currentColor"
      d="M7.84 6.63c0-.38.33-.48.59-.26l.71.6.63-.71c.14-.17.33-.17.48 0l.62.71.7-.6c.26-.22.59-.12.59.26v1.21c0 1.25-.68 1.89-1.78 2.07v1.74c.93-.99 2.2-1.29 3.58-1.29-.34 1.65-1.89 2.91-3.58 2.96v.84h-.76v-.84c-1.69-.05-3.24-1.31-3.58-2.96 1.38 0 2.65.3 3.58 1.29V9.91c-1.1-.18-1.78-.82-1.78-2.07Z"
    />
  </Symbol>
)

export const TerminalIcon = () => (
  <Symbol size={20} strokeWidth="1.15">
    <rect x="2.65" y="4.3" width="14.7" height="11.45" rx="1.48" />
    <path d="m5 7.2 2.63 1.64L5 10.5m4.1-.18h2.56" />
  </Symbol>
)

export const NetworkIcon = () => (
  <Symbol size={20} strokeWidth="1.05">
    <circle cx="10" cy="10" r="6.5" />
    <path d="M10 3.5C5.2 9.14 6.09 14.52 8.06 16.12M10 3.5c-1.13 3.74-.15 10.25 1.82 12.68M10 3.5c1.06 4.2 2.12 7.16 5.27 9.89M4.36 6.73c2.17 2.87 8.98 4.49 11.94 1.65M3.68 11.43c3.33 2.51 8.48 2.43 11.84 1.91" />
  </Symbol>
)

export const InspectIcon = () => (
  <Symbol size={20} strokeWidth="1.12">
    <circle cx="10" cy="10" r="5.85" />
    <path d="M10 2.25v4.86m0 5.78v4.86M2.25 10h4.86m5.78 0h4.86" />
  </Symbol>
)

export const ExtensionsIcon = () => (
  <Symbol size={20} strokeWidth="1.25">
    <path d="M4.6 7.65V6.2C4.6 4.77 5.34 4.12 6.56 4.12H7.87V5.06a2.13 2.13 0 0 0 4.26 0V4.12H13.44C14.66 4.12 15.4 4.77 15.4 6.2V7.65H16.52a2.35 2.35 0 0 1 0 4.7H15.4V13.8C15.4 15.23 14.66 15.88 13.44 15.88H12.13V14.94a2.13 2.13 0 0 0-4.26 0V15.88H6.56C5.34 15.88 4.6 15.23 4.6 13.8V12.35H3.48a2.35 2.35 0 0 1 0-4.7Z" />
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
  placeholder,
  fallback,
  url,
  favicon,
  icon,
  size = 16,
}: {
  placeholder?: boolean
  fallback?: ReactNode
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
  if (url.startsWith('arc-file://') || url.startsWith('arc://file/'))
    return /\.(?:webm|mp4|m4v|mov|ogv)(?:#|$)/i.test(url) ? (
      <SquarePlay size={size} strokeWidth={1.65} />
    ) : (
      <FileText size={size} strokeWidth={1.65} />
    )
  if (url === 'arc://shortcuts') return <FileText size={size} />
  if (url.startsWith('arc://')) {
    const source = webUIIcon(url)
    return source ? (
      <img
        alt=""
        className="favicon"
        src={source[0]}
        srcSet={source[1] + ' 2x'}
        width={size}
        height={size}
        draggable={false}
      />
    ) : (
      <AppMark size={size} />
    )
  }
  const host = hostOf(url)
  if (host === 'github.com') return <GithubMark size={size} />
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
  if (host === 'scholar.google.com')
    return (
      <svg aria-hidden data-site-icon="scholar" width={size} height={size} viewBox="0 0 16 16">
        <path d="M8 1 0.5 7 8 13Z" fill="#4285f4" />
        <path d="M8 1 15.5 7 8 13Z" fill="#3669c3" />
        <path d="M4.12 10a4 4 0 0 1 7.76 0Z" fill="#77a6fa" />
        <path d="M4.12 10a4 4 0 1 0 7.76 0Z" fill="#a0c3ff" />
      </svg>
    )
  if (host === 'music.youtube.com')
    return (
      <svg aria-hidden width={size} height={size} viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="8" fill="#f03" />
        <circle cx="8" cy="8" r="5.15" fill="none" stroke="white" strokeWidth=".7" />
        <path d="M6.55 5.4v5.2l4.42-2.6Z" fill="white" />
      </svg>
    )
  if (placeholder) {
    const edge = size * 0.875
    return <span aria-hidden className="favicon-placeholder" style={{ width: edge, height: edge }} />
  }
  return fallback ?? <Globe size={size} strokeWidth={1.7} opacity={0.74} />
}
