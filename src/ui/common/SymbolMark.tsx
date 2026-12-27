import {
  star,
  bookmark,
  heart,
  flag,
  flash,
  triangle,
  medical,
  notifications,
  bulb,
  shapes,
  grid,
  apps,
  layers,
  server,
  albums,
  copy,
  folder,
  fileTrayFull,
  calendar,
  mail,
  checkbox,
  document,
  book,
  chatbubbleEllipses,
  people,
  terminal,
  construct,
  square,
  egg,
  ellipse,
  moon,
  sunny,
  planet,
  leaf,
  cloud,
  paw,
  bag,
  gift,
  bed,
  restaurant,
  barbell,
  airplane,
  musicalNote,
  colorPalette,
  videocam,
  bandage,
  codeSlash,
  baseball,
  cloudOutline,
  map,
  bonfire,
  pizza,
  skull,
  receipt,
  thumbsUp,
  train,
  logoRss,
  logoGithub,
  logoFigma,
  search,
} from 'ionicons/icons'
import { symbolName, type SymbolName } from '../../shared/symbols'

// Only the icons referenced here are included in the renderer bundle.
const svgIcons: Record<SymbolName, string> = {
  star,
  bookmark,
  heart,
  flag,
  flash,
  triangle,
  medical,
  notifications,
  bulb,
  shapes,
  grid,
  apps,
  layers,
  server,
  albums,
  copy,
  folder,
  fileTrayFull,
  calendar,
  mail,
  checkbox,
  document,
  book,
  chatBubbleEllipses: chatbubbleEllipses,
  people,
  terminal,
  construction: construct,
  square,
  egg,
  ellipse,
  moon,
  sunny,
  planet,
  leaf,
  cloud,
  paw,
  bag,
  gift,
  bed,
  restaurant,
  barbell,
  airplane,
  musicalNote,
  colorPallete: colorPalette,
  video: videocam,
  bandage,
  code: codeSlash,
  baseball,
  cloudOutline,
  map,
  bonfire,
  pizza,
  skull,
  receipt,
  thumbsUp,
  train,
  rss: logoRss,
  github: logoGithub,
  figma: logoFigma,
  search,
  linear: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <clipPath id="disc"><circle cx="12" cy="12" r="11"/></clipPath>
    <path clip-path="url(#disc)" d="M0 0H24V24Z M0 2.2L21.8 24H18.8L0 5.2Z M0 7.4L16.6 24H13.6L0 10.4Z M0 12.6L11.4 24H0Z"/>
  </svg>`,
}
const masks = new Map<SymbolName, string>()
export function glyphImage(name: SymbolName) {
  if (!masks.has(name)) {
    const svg = svgIcons[name]
    masks.set(name, 'data:image/svg+xml,' + encodeURIComponent(svg.slice(svg.indexOf(',') + 1)))
  }
  return masks.get(name)!
}
export function SymbolMark({ icon, size = 16 }: { icon?: string; size?: number }) {
  const name = symbolName(icon)
  if (!name) return <>{icon}</>
  return (
    <span
      className="symbol-mark"
      data-symbol={name}
      aria-hidden
      style={{ width: size, height: size, maskImage: 'url("' + glyphImage(name) + '")' }}
    />
  )
}

// In the Space dock an emoji needs its own layer too. The button fill
// and its mark each fade once, even when the mark is a text glyph.
export function DockMark({ icon, size = 14 }: { icon?: string; size?: number }) {
  if (!icon) return <i aria-hidden />
  return (
    <span className="dock-glyph" aria-hidden>
      <SymbolMark icon={icon} size={size} />
    </span>
  )
}
