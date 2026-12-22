import { useLayoutEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import { springTiming } from '../../shared/spring'
import { systemSymbols } from '../../shared/systemSymbols'
import { Popover } from '../common/Controls'
import { get, useUI } from '../store'

// The 262 pt AX frame includes a 13 pt halo on either side of the panel.
// The 236 pt visible surface includes the 10 pt inset around the tools.
const panelWidth = 236
const opening = { display: 'contents', '--site-open': springTiming(0.31, 0.8, 0.42) } as CSSProperties

// Leave a noninteractive copy during dismissal. Keyboard focus and pointer
// events return to the page immediately, even on an interrupted opening.
function retreat(card: HTMLElement) {
  const state = get()
  const app = card.closest('.app')
  if (
    !app ||
    state.panel ||
    state.sheet ||
    !state.focused ||
    state.library ||
    !state.data.settings.animations ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    getComputedStyle(card).visibility !== 'visible'
  )
    return
  const copy = card.cloneNode(true) as HTMLElement
  copy.classList.add('site-departure')
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  const from = getComputedStyle(card).transform
  const alpha = getComputedStyle(card.querySelector('.site-card-content')!).opacity
  app.appendChild(copy)
  copy.querySelector('.site-card-content')!.scrollTop =
    card.querySelector('.site-card-content')!.scrollTop
  const timing: KeyframeAnimationOptions = {
    duration: 184,
    easing: 'cubic-bezier(.39,.025,.53,.88)',
    fill: 'forwards',
  }
  const collapse = copy.animate([{ transform: from }, { transform: 'scale(.01)' }], timing)
  for (const el of copy.querySelectorAll('.site-card-content, .site-material > *'))
    el.animate([{ opacity: alpha }, { opacity: 0 }], timing)
  const remove = () => copy.remove()
  void collapse.finished.then(remove, remove)
}

export function SitePanel({ children, height }: { children: ReactNode; height: number }) {
  const mount = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    document.querySelector('.site-departure')?.remove()
    const card = mount.current!.querySelector<HTMLElement>('.site-card')!
    return () => retreat(card)
  }, [])
  const a = useUI((s) => s.anchor)
  const point = a ? { x: a.x + (a.width - panelWidth) / 2, y: a.y + a.height + 12 } : undefined
  return (
    <div ref={mount} style={opening}>
      <Popover
        className="site-card"
        width={panelWidth}
        height={height}
        point={point}
        arrow
        frame={material}
      >
        {children}
      </Popover>
    </div>
  )
}

// Use one backdrop for both the tip and body. Two overlapping filters leave
// a horizontal seam where the tip crosses a contrasting page or sidebar.
function material(w: number, height: number, tip?: number) {
  const h = height + 11
  const t = tip === undefined ? undefined : Math.min(w - 31, Math.max(31, tip))
  const arrow =
    t === undefined ? '' : `H${t - 16} C${t - 9} 11 ${t - 6} .5 ${t} .5 S${t + 9} 11 ${t + 16} 11`
  const path = `M20 11 ${arrow} H${w - 20} Q${w - 9} 11 ${w - 4.5} 15.5 Q${w} 20 ${w} 31
    V${h - 20} Q${w} ${h - 9} ${w - 4.5} ${h - 4.5} Q${w - 9} ${h} ${w - 20} ${h}
    H20 Q9 ${h} 4.5 ${h - 4.5} Q0 ${h - 9} 0 ${h - 20}
    V31 Q0 20 4.5 15.5 Q9 11 20 11Z`.replaceAll('\n', ' ')
  return (
    <div className="site-material" aria-hidden data-tip-x={t}>
      <div style={{ clipPath: 'path("' + path + '")' }} />
      <svg width={w} height={h} fill="none">
        <path d={path} stroke="var(--site-rim)" strokeWidth="1.5" />
        <path d={path} stroke="var(--site-sheen)" transform="translate(0 .5)" strokeWidth=".75" />
      </svg>
    </div>
  )
}

const glyphs = {
  sitePreview:
    '<path fill-rule="evenodd" d="M.2 7.1C1.5 3.8 4 .8 8 .8s6.5 3 7.8 6.3a3 3 0 0 1 0 1.8C14.5 12.2 12 15.2 8 15.2S1.5 12.2.2 8.9a3 3 0 0 1 0-1.8ZM8 2.8a3.75 5.2 0 1 0 0 10.4A3.75 5.2 0 1 0 8 2.8Zm0 2.1a2.25 3.1 0 1 0 0 6.2 2.25 3.1 0 1 0 0-6.2Z"/>',
  siteHammer:
    '<path d="M8.4 2.7c-.7-1.4-3.4-.7-4 .1-.4.3-.9-.2-.6-.7C5.4-.3 9.3-.7 11.2 1.4l2.3 2.3c.6.6.1 1.4.8 2l1.3 1.2c.5.5.5 1.1 0 1.6l-1.9 1.9c-.4.4-1.1.4-1.6 0l-1.2-1.3c-.6-.7-1.5-.2-2-.8L7.8 7.2c-.7-.7 1.3-3.1.6-4.5ZM7.4 7.3 9 8.8l-5.7 6.6c-.6.6-1.2.6-1.7.1L.4 14.3c-.5-.5-.6-1.3.1-1.8Z"/>',
  siteShield:
    '<path d="M7 .6 2 2.7c-.5.2-.8.7-.8 1.5v4.5c0 3.1 3.4 5.5 6 6.7.6.3 1 .3 1.6 0 2.6-1.2 6-3.6 6-6.7V4.2q0-1.2-.9-1.5L9 .6q-1-.4-2 0Z"/>',
  siteGear:
    '<path fill-rule="evenodd" d="M7.2.1h1.6a.7.7 0 0 1 .7.55l.32 1.37 1.17.49 1.19-.74a.7.7 0 0 1 .88.1l1.06 1.06a.7.7 0 0 1 .1.88l-.74 1.19.49 1.17 1.37.32a.7.7 0 0 1 .55.7v1.6a.7.7 0 0 1-.55.7l-1.37.32-.49 1.17.74 1.19a.7.7 0 0 1-.1.88l-1.06 1.06a.7.7 0 0 1-.88.1l-1.19-.74-1.17.49-.32 1.37a.7.7 0 0 1-.7.55H7.2a.7.7 0 0 1-.7-.55l-.32-1.37-1.17-.49-1.19.74a.7.7 0 0 1-.88-.1l-1.06-1.06a.7.7 0 0 1-.1-.88l.74-1.19-.49-1.17-1.37-.32a.7.7 0 0 1-.55-.7V7.2a.7.7 0 0 1 .55-.7l1.37-.32.49-1.17-.74-1.19a.7.7 0 0 1 .1-.88L2.94 1.88a.7.7 0 0 1 .88-.1l1.19.74 1.17-.49.32-1.37A.7.7 0 0 1 7.2.1ZM8 5.35a2.65 2.65 0 1 1 0 5.3 2.65 2.65 0 1 1 0-5.3Z"/>',
  sitePin:
    '<path d="M1 1.4Q1 0 2.4 0h11.2c1.7 0 1.8 2.2.5 2.6l-1.6.5-.6 4.3 2.8 1.5c1.8.9 1.3 2-.3 2H9.6L8.6 16H7.4l-1-5.1H1.6c-1.6 0-2.1-1.1-.3-2l2.8-1.5-.6-4.3-1.6-.5Q1 2.4 1 1.4Z"/>',
  siteBoost:
    '<path d="M7.8 5.4 9 1c.2-.8 1-.9 1.5-.4l5 5q.7.7 0 1.4l-2.2 2.2-1.5-1.5-1.1 1.1 1.5 1.5-1.6 1.6c-.6.6-1 .6-1.6 0L7 10l-2.8 4.7C2.4 17.8-1.4 14 .9 12.2L6 9 4.4 7.4q-.8-.8 0-1.6l1.8-1.7Z"/><path d="M3 .2Q3.5 2.5 5.8 3 3.5 3.5 3 5.8 2.5 3.5.2 3 2.5 2.5 3 .2Zm10 11q.5 1.8 2.5 2.3-2 .5-2.5 2.4-.5-1.9-2.6-2.4 2.1-.5 2.6-2.3Z"/>',
}
type Badge = keyof typeof glyphs
const fallback = (shape: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" preserveAspectRatio="none">' +
      shape +
      '</svg>',
  )

// Subtract the glyph from the disk so the actual material shows through it.
export function SiteBadge({ name }: { name: Badge }) {
  const native = useUI((s) => (name === 'siteBoost' ? undefined : s.systemMasks?.[name]))
  const w = name === 'siteBoost' ? 16 : systemSymbols[name][3]
  const h = name === 'siteBoost' ? 16 : systemSymbols[name][4]
  const image = native ?? fallback(glyphs[name])
  return (
    <i
      aria-hidden
      style={{
        maskImage: 'linear-gradient(black,black),url("' + image + '")',
        maskSize: `100% 100%, ${w}px ${h}px`,
        maskPosition: 'center',
        maskRepeat: 'no-repeat',
        maskComposite: 'subtract',
      }}
    />
  )
}
