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
  basket,
  gift,
  bed,
  restaurant,
  barbell,
  airplane,
  musicalNotes,
  colorPalette,
  videocam,
  bandage,
  code,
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
import { useEffect, useState } from 'react'
import { macSymbolName, symbolName, type SymbolName } from '../../shared/symbols'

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
  // The stored names are stable, even where they differ from the artwork.
  bag: basket,
  gift,
  bed,
  restaurant,
  barbell,
  airplane,
  musicalNote: musicalNotes,
  colorPallete: colorPalette,
  video: videocam,
  bandage,
  // Match the thicker silhouette of the two outlined marks at picker size.
  code: code.replace('<path ', '<path stroke="black" stroke-width="6" '),
  baseball,
  // The ion-icon component's stylesheet is absent inside an image mask.
  // Provide the path's outline here or this becomes a second filled cloud.
  cloudOutline: cloudOutline.replace(
    "class='ionicon-fill-none ionicon-stroke-width'",
    'fill="none" stroke="black" stroke-width="40"',
  ),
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
const systemMasks = new Map<string, { image?: string; pending?: Promise<string | undefined> }>()

// Mount only for a named Mac symbol. Never put imported strings into a mask URL.
// Multiple surfaces can ask for one icon in the same commit, including the dock,
// sidebar header and a moving Space tile.
export function MacMark({ name, size }: { name: string; size?: number }) {
  const [mask, setMask] = useState(() => systemMasks.get(name)?.image)
  useEffect(() => {
    let entry = systemMasks.get(name)
    if (!entry) {
      if (systemMasks.size >= 128) systemMasks.delete(systemMasks.keys().next().value!)
      const record = {
        pending: window.arc.request('sidebarSymbol', 'symbol:sf:' + name).catch(() => undefined),
      }
      entry = record
      systemMasks.set(name, entry)
      void record.pending.then((image) => {
        if (systemMasks.get(name) === record) systemMasks.set(name, { image })
      })
    }
    let live = true
    if (entry.pending) void entry.pending.then((image) => live && setMask(image))
    else setMask(entry.image)
    return () => {
      live = false
    }
  }, [name])
  return (
    <span
      className="symbol-mark"
      data-mac-symbol={name}
      aria-hidden
      style={{ width: size, height: size, maskImage: 'url("' + (mask || glyphImage('ellipse')) + '")' }}
    />
  )
}
export function SymbolMark({ icon, size = 16 }: { icon?: string; size?: number }) {
  const name = symbolName(icon)
  const mac = macSymbolName(icon)
  if (mac) return <MacMark key={mac} name={mac} size={size} />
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
