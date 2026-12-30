import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
} from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { AppearanceGlyph } from './AppearanceGlyph'
import { emptyTheme, nextTexture, textureStyle, themeStops } from '../../shared/themes'
import { ThemeEdits, crossesMark, dialValue, wheelAdjustment } from './themeControls'
import { springTiming } from '../../shared/spring'
import type { Appearance, Theme, RGB } from '../../shared/types'
import { displayColor } from '../../shared/gamut'
import {
  angles,
  arrangeFill,
  clamp,
  fromHex,
  padColor,
  padPoint,
  paints,
  paletteAccent,
} from '../../shared/colors'
import { IconButton } from '../common/IconButton'

type Control = { disabled: boolean; value: number; change: (next: number, wheel?: boolean) => void }

function useWheel(control: Control) {
  const node = useRef<HTMLDivElement>(null)
  const current = useRef(control)
  useLayoutEffect(() => {
    current.current = control
  })
  useEffect(() => {
    const el = node.current
    if (!el) return
    function wheel(event: WheelEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || !event.isTrusted) return
      event.stopPropagation()
      event.preventDefault()
      if (current.current.disabled) return
      const { value, change } = current.current
      const next = wheelAdjustment(value, event.deltaX, event.deltaY, event.deltaMode)
      if (next !== value) {
        current.current = { value: next, change, disabled: false }
        change(next, true)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  return node
}
function nudge(e: KeyboardEvent, control: Control) {
  const distance = e.shiftKey ? 0.1 : 0.025
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowLeft':
      control.change(clamp(control.value - distance))
      break
    case 'ArrowUp':
    case 'ArrowRight':
      control.change(clamp(control.value + distance))
      break
    case 'Home':
      control.change(0)
      break
    case 'End':
      control.change(1)
      break
    default:
      return
  }
  e.preventDefault()
}
const thumbMotion = springTiming(0.25, 0.9, 0.35)

function Intensity(control: Control) {
  const ref = useWheel(control)
  const { value, change, disabled } = control
  const grab = useRef(0)
  function localX(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    return ((e.clientX - rect.x) * 226) / rect.width
  }
  const move = (e: PointerEvent) => {
    change(clamp((localX(e) - grab.current - 11.5) / 202.8))
  }
  const x = 11.5 + value * 202.8
  const height = 14.25 * (disabled ? 0.8 : value)
  const segments = 11 * 32
  const points = Array.from(
    { length: segments + 1 },
    // The resting wave ends inside the two rounded ends of the track.
    // The recorded crests are 38 pt apart on a 224 pt rail.
    (_, i) => 7.5 + (i / segments) * 209 + ',' + (27 - height * Math.sin((i / segments) * 11 * Math.PI)),
  ).join(' ')
  return (
    <div
      ref={ref}
      className="wave"
      role="slider"
      aria-label="Intensity"
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={disabled ? undefined : (e) => nudge(e, control)}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return
        const thumb = e.target instanceof HTMLSpanElement
        grab.current = thumb ? localX(e) - x : 0
        e.currentTarget.setPointerCapture(e.pointerId)
        if (!thumb) move(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
      }}
    >
      <svg width="224" height="54" viewBox="0 0 224 54">
        <rect x="0" y="19.5" width="224" height="15" rx="7.5" fill="currentColor" opacity=".07" />
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          opacity=".15"
        />
        {!disabled && (
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinecap="round"
            opacity=".36"
            style={{ clipPath: 'inset(-6px ' + (224 - x) + 'px -6px -6px)' }}
          />
        )}
      </svg>
      {!disabled && (
        <span
          style={{
            left: x,
            width: 11.4 + 14.1 * value,
            height: 40.5 + 12.7 * value,
            transition: 'scale ' + thumbMotion,
          }}
        />
      )}
    </div>
  )
}
function Grain(control: Control & { texture: Theme['overlay']; cycle: () => void }) {
  const ref = useWheel(control)
  const { value, change, disabled, texture = 'grain', cycle } = control
  function move(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - (rect.x + rect.width / 2)
    const y = e.clientY - (rect.y + rect.height / 2)
    const next = dialValue(x, y, value, e.type === 'pointermove')
    if (next !== value) change(next)
  }
  return (
    <div ref={ref} className="grain-dial">
      <div
        className="grain-ring"
        role="slider"
        aria-label="Grain"
        aria-valuenow={Math.round(value * 100)}
        aria-valuetext={texture + ' ' + Math.round(value * 100) + '%'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={disabled ? undefined : (e) => nudge(e, control)}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        {Array.from({ length: 20 }, (_, i) => (
          <i
            key={i}
            style={{
              transform: 'rotate(' + i * 18 + 'deg) translateY(-32px)',
              opacity: i / 20 < value ? 0.59 : 0.19,
            }}
          />
        ))}
        {!disabled && <span style={{ transform: 'rotate(' + value * 360 + 'deg) translateY(-32px)' }} />}
      </div>
      <button
        className="grain-preview"
        type="button"
        aria-label="Cycle noise texture"
        disabled={disabled}
        data-tip={disabled ? undefined : 'Cycle noise texture'}
        data-texture={texture}
        onClick={cycle}
      >
        <div
          key={texture}
          style={{
            opacity: value,
            backgroundImage: texture === 'grain' ? undefined : textureStyle(texture),
          }}
        />
      </button>
    </div>
  )
}

function coordinates(e: PointerEvent) {
  const rect = e.currentTarget.getBoundingClientRect()
  return { x: ((e.clientX - rect.x) * 340) / rect.width, y: ((e.clientY - rect.y) * 340) / rect.height }
}
export type ThemeCardProps = {
  navigating?: boolean
  value: Theme
  change: (next: Theme) => void
  onClose: () => void
  x: number
  y: number
}
// All five pages move as one strip. The gradient palette uses the same
// base colors as the first, with two more stops on the analogous wheel.
const palettes = paints.map((colors, page) =>
  colors.map((color) => {
    const fill = arrangeFill(color, page === 1 ? 3 : 1)
    const list = fill.colors.map((c, i) => displayColor(c, fill.extended?.[i]))
    const background =
      page === 1 ? 'linear-gradient(135deg in oklab,' + list.slice(0, 2).join(',') + ')' : color
    return { color, fill, background }
  }),
)

type EditorProps = ThemeCardProps & {
  appearance: Appearance
  savedPage: number
  dark: boolean
  animations: boolean
  appearanceChanged: (value: Appearance) => void
  pageChanged: (index: number) => void
  tick: () => void
  onClosing?: () => void
  detached?: boolean
  flip?: boolean
}

// The appearance bubble follows the original hover point, including in
// the detached Library panel where the browser's tooltip layer is absent.
function AppearanceButtons({ mode, change }: { mode: Appearance; change: (mode: Appearance) => void }) {
  const wait = useRef<number | undefined>(undefined)
  const [hint, show] = useState<{
    id: Appearance
    label: string
    left: number
    top: number
    visible: boolean
  }>()
  useEffect(() => () => window.clearTimeout(wait.current), [])
  function dismiss() {
    window.clearTimeout(wait.current)
    show((previous) => (previous?.visible ? { ...previous, visible: false } : previous))
  }
  function hover(e: PointerEvent<HTMLButtonElement>, id: Appearance, label: string) {
    if (e.buttons || hint?.visible) return
    window.clearTimeout(wait.current)
    const rect = e.currentTarget.parentElement!.getBoundingClientRect()
    const left = e.clientX - rect.x
    const top = e.clientY - rect.y + 16
    wait.current = window.setTimeout(() => show({ id, label, left, top, visible: true }), 630)
  }
  return (
    <div className="pad-options" onKeyDown={dismiss} onPointerDown={dismiss}>
      {(
        [
          ['auto', 'Auto'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ] as const
      ).map(([id, name]) => (
        <IconButton
          key={id}
          label={name}
          data-tip={undefined}
          aria-pressed={mode === id}
          aria-describedby={hint?.visible && hint.id === id ? 'appearance-hint' : undefined}
          onPointerMove={(e) => hover(e, id, name === 'Auto' ? 'Automatic' : name)}
          onPointerLeave={dismiss}
          onClick={() => change(id)}
        >
          <AppearanceGlyph mode={id} />
        </IconButton>
      ))}
      {hint && (
        <div
          role="tooltip"
          id="appearance-hint"
          aria-hidden={!hint.visible}
          style={{ left: hint.left, top: hint.top }}
        >
          {hint.label} <br />
          Appearance
        </div>
      )}
    </div>
  )
}

export function ThemeSurface({
  value,
  change,
  onClose,
  x,
  y,
  navigating,
  appearance: global,
  savedPage,
  dark,
  animations,
  appearanceChanged,
  pageChanged,
  tick,
  detached,
  onClosing,
  flip,
}: EditorProps) {
  const page = Number.isInteger(savedPage) && palettes[savedPage] ? savedPage : 0
  const [history] = useState(() => new ThemeEdits())
  const { theme: fill, empty } = themeStops(value, global === 'auto' ? dark : global === 'dark')
  function edit(next: Theme, control?: 'grain' | 'intensity') {
    if (history.record(value, next, control)) change(next)
  }
  const previous = useRef<Pick<Theme, 'intensity' | 'grain' | 'overlay'> | undefined>(undefined)
  function adjust(key: 'grain' | 'intensity', next: number, wheel?: boolean) {
    const before = fill[key]
    if (empty || next === before) return
    if (crossesMark(key, before, next)) tick()
    const darkFill = value.darkFill
    edit(
      { ...value, [key]: next, darkFill: darkFill && { ...darkFill, [key]: next } },
      wheel ? key : undefined,
    )
  }
  function cycle() {
    const overlay = nextTexture(fill.overlay)
    edit({ ...value, overlay, darkFill: value.darkFill && { ...value.darkFill, overlay } })
  }
  const ref = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const dragging = useRef<
    | {
        pointer: number
        pending?: { x: number; y: number }
        index: number
        dx: number
        dy: number
        base: string
        precise?: RGB
      }
    | undefined
  >(undefined)
  // Imported light and dark fills can have different dots and wheels.
  // Keep the pair untouched until a color is actually edited.
  const colors = empty ? [] : fill.colors
  const count = colors.length
  const chosen = colors[0] || '#6cbad9'
  const wheel = fill.wheel ?? 'analogous'
  const primaryRGB = count ? fill.extended?.[0] : undefined
  const points = colors.map((c, i) => padPoint(c, fill.extended?.[i]))
  const left = detached ? 14 : clamp(x + 14, 8, innerWidth - 363)
  const top = detached ? 14 : clamp(y - 249, 14, Math.max(8, innerHeight - 522))
  const mark = clamp(y - top, 18, 477)
  function close() {
    if (closing.current) return
    closing.current = true
    const el = ref.current
    if (!el || !animations || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onClose()
      return
    }
    const style = getComputedStyle(el)
    const start = { transform: style.transform, opacity: style.opacity }
    for (const animation of el.getAnimations()) animation.cancel()
    const anim = el.animate([start, { transform: 'scale(.03)', opacity: 0 }], {
      duration: detached ? 100 : 148,
      easing: 'ease-in',
      fill: 'forwards',
    })
    onClosing?.()
    anim.onfinish = onClose
  }
  function colorsWith(
    { colors: list, extended }: Pick<Theme, 'colors' | 'extended'>,
    arrangement = wheel,
  ) {
    if (!list.length) {
      // Keep these adjustments available in this editing session without
      // changing the default backdrop or saving hidden grain on it.
      previous.current = { grain: fill.grain, intensity: fill.intensity, overlay: fill.overlay }
      return edit(emptyTheme)
    }
    const finish = empty && previous.current ? previous.current : fill
    edit({
      ...value,
      grain: finish.grain,
      intensity: finish.intensity,
      overlay: finish.overlay,
      colors: list,
      extended,
      appearance: 'auto',
      basicColor: undefined,
      darkFill: undefined,
      palette: undefined,
      semantic: undefined,
      material: 'light',
      contentAppearance: undefined,
      vibrant: true,
      angle: 135,
      wheel: arrangement,
      accent: paletteAccent(list[0], extended?.[0]),
    })
  }
  useLayoutEffect(() => {
    if (navigating) close()
  }, [navigating])
  function grab(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return
    const pt = coordinates(e)
    const control = e.target.closest('.pad-options')
    // A knob can sit entirely behind an appearance or color button. A
    // click still belongs to the button. Only capture a drag after it moves.
    const handle = control
      ? points.findIndex(({ x, y }, i) => Math.hypot(pt.x - x, pt.y - y) <= (i ? 13.5 : 22.5))
      : e.target.closest<HTMLElement>('[data-handle]')?.dataset.handle
    if (handle === -1) return
    const index = Number(handle ?? 0)
    const anchor = handle === undefined ? pt : points[index]
    dragging.current = {
      pointer: e.pointerId,
      pending: control ? pt : undefined,
      index,
      dx: anchor.x - pt.x,
      dy: anchor.y - pt.y,
      base: chosen,
      precise: primaryRGB,
    }
    if (!control) e.currentTarget.setPointerCapture(e.pointerId)
    if (handle === undefined) move(e)
  }
  function release(e: PointerEvent) {
    if (e.pointerId === dragging.current?.pointer) dragging.current = undefined
  }
  function move(e: PointerEvent) {
    const drag = dragging.current
    if (!drag || drag.pointer !== e.pointerId || !(e.buttons & 1)) return
    const { x, y } = coordinates(e)
    if (drag.pending) {
      if (Math.hypot(x - drag.pending.x, y - drag.pending.y) < 3) return
      drag.pending = undefined
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const turn = angles(count, wheel)[drag.index] ?? 0
    const primary = padColor(x + drag.dx, y + drag.dy, drag.base, turn, drag.precise)
    colorsWith(arrangeFill(primary.hex, Math.max(1, count), wheel, primary.srgb))
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const frames = Array.from({ length: 50 }, (_, i) => {
      const t = (i / 49) * 0.45
      const spring = 1 - Math.exp(-14.41 * t) * (Math.cos(11.57 * t) + 1.245 * Math.sin(11.57 * t))
      return { transform: 'scale(' + spring + ')', opacity: Math.min(1, spring) }
    })
    el.animate(frames, { duration: 450 })
  }, [])
  useEffect(() => {
    function key(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement))) {
        e.stopImmediatePropagation()
        e.preventDefault()
        close()
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.stopImmediatePropagation()
        e.preventDefault()
        const last = history.restore(value, e.shiftKey)
        if (last) change(last)
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', close)
    }
  })
  function turnPage(delta: number) {
    const next = page + delta
    if (!palettes[next]) return
    pageChanged(next)
  }
  return (
    <div
      className="dismiss-layer theme-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        ref={ref}
        className="floating-panel theme-editor"
        role="dialog"
        aria-label="Edit Theme"
        onPointerDownCapture={(e) => {
          if (
            e.button === 0 &&
            e.target instanceof Element &&
            e.target.closest('.wave,.pad,.grain-ring')
          )
            history.start()
        }}
        onPointerUpCapture={() => history.end()}
        onPointerCancelCapture={() => history.end()}
        onLostPointerCapture={() => history.end()}
        style={{ left, top, transformOrigin: (flip ? 'calc(100% - 1.5px) ' : '1.5px ') + mark + 'px' }}
      >
        <div className="theme-container">
          <div
            className="pad"
            onPointerDown={grab}
            onPointerMove={move}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={(e) => {
              if (e.target === e.currentTarget) release(e)
            }}
          >
            <div className="dot-sheet">
              <span className="pad-grid" aria-hidden />
              {!count && <p>Tap to pick a color for this space</p>}
              {points.map(({ x, y }, i) => (
                <button
                  key={i}
                  data-handle={i}
                  className="pad-knob"
                  style={{ left: x, top: y, background: displayColor(colors[i], fill.extended?.[i]) }}
                  aria-label={'Adjust color ' + (i + 1)}
                  onKeyDown={(e) => {
                    if (!e.key.startsWith('Arrow')) return
                    e.preventDefault()
                    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
                    const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
                    const step = e.shiftKey ? 10 : 2
                    const primary = padColor(
                      x + dx * step,
                      y + dy * step,
                      chosen,
                      angles(count, wheel)[i],
                      primaryRGB,
                    )
                    colorsWith(arrangeFill(primary.hex, count, wheel, primary.srgb))
                  }}
                />
              ))}
            </div>
            <AppearanceButtons mode={global} change={appearanceChanged} />
            <div className="pad-options pad-color-controls">
              <IconButton
                label="Remove color"
                disabled={!count}
                onClick={() => colorsWith(arrangeFill(chosen, count - 1, wheel, primaryRGB))}
              >
                <Minus size={17} strokeWidth={3} />
              </IconButton>
              <IconButton
                label="Add color"
                disabled={!count || count >= 3 || (count === 1 && fromHex(chosen, primaryRGB).s < 0.001)}
                onClick={() => {
                  const next = count <= 1 ? 'opposite' : wheel
                  colorsWith(arrangeFill(chosen, count + 1, next, primaryRGB), next)
                }}
              >
                <Plus size={17} strokeWidth={3} />
              </IconButton>
            </div>
          </div>
          <div className="paint-strip">
            <IconButton label="Previous colors" disabled={page === 0} onClick={() => turnPage(-1)}>
              <ChevronLeft size={24} />
            </IconButton>
            <div className="palette-viewport">
              <div className="palette-track" style={{ transform: 'translateX(' + -page * 100 + '%)' }}>
                {palettes.map((palette, number) => (
                  <div key={number} className="paint-swatches" inert={number !== page}>
                    {palette.map(({ color, fill, background }, index) => (
                      <button
                        key={color}
                        type="button"
                        title={color}
                        aria-label={number === page ? 'Preset ' + (index + 1) : undefined}
                        aria-pressed={chosen === color && count === fill.colors.length}
                        style={{ background }}
                        onClick={() => colorsWith(fill, 'analogous')}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <IconButton
              label="Next colors"
              disabled={page === palettes.length - 1}
              onClick={() => turnPage(1)}
            >
              <ChevronRight size={24} />
            </IconButton>
          </div>
          <div className="texture-controls">
            <Intensity
              disabled={empty}
              value={fill.intensity}
              change={(next, wheel) => adjust('intensity', next, wheel)}
            />
            <Grain
              disabled={empty}
              value={empty ? 0 : fill.grain}
              texture={fill.overlay}
              cycle={cycle}
              change={(next, wheel) => adjust('grain', next, wheel)}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
