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
