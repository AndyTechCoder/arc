import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
} from 'react'
import { ChevronLeft, ChevronRight, Minus, Moon, Plus, Sparkles, Sun } from 'lucide-react'
import { THEMES, cloneTheme } from '../../shared/themes'
import type { Theme, RGB } from '../../shared/types'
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
import { get, hidePanel, organize, update, useUI } from '../store'
import { IconButton } from '../common/Controls'

type Control = { value: number; change: (next: number) => void }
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
function Intensity(control: Control) {
  const { value, change } = control
  const move = (e: PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect()
    change(clamp((((e.clientX - rect.x) / rect.width) * 226 - 11.5) / 202.8))
  }
  const x = 11.5 + value * 202.8
  const points = Array.from(
    { length: 337 },
    (_, i) => (i / 336) * 224 + ',' + (27 - 14.25 * value * Math.sin((i / 336) * 12 * Math.PI)),
  ).join(' ')
  return (
    <div
      className="wave"
      role="slider"
      aria-label="Intensity"
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      onKeyDown={(e) => nudge(e, control)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
      }}
    >
      <svg width="224" height="54" viewBox="0 0 224 54">
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          opacity=".15"
        />
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          opacity=".42"
          style={{ clipPath: 'inset(-6px ' + (224 - x) + 'px -6px -6px)' }}
        />
      </svg>
      <span style={{ left: x, width: 11.4 + 14.1 * value, height: 40.5 + 12.7 * value }} />
    </div>
  )
}
function Grain(control: Control) {
  const { value, change } = control
  function move(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - (rect.x + rect.width / 2),
      y = e.clientY - (rect.y + rect.height / 2)
    if (Math.hypot(x, y) < 7) return
    const next = (1 + Math.atan2(x, -y) / (Math.PI * 2)) % 1
    if (e.type === 'pointermove' && Math.abs(next - value) > 0.75) change(value < 0.5 ? 0 : 1)
    else change(next)
  }
  return (
    <div
      className="grain-dial"
      role="slider"
      aria-label="Grain"
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      onKeyDown={(e) => nudge(e, control)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
      }}
    >
      <div className="grain-preview">
        <div style={{ opacity: value }} />
      </div>
      {Array.from({ length: 20 }, (_, i) => (
        <i
          key={i}
          style={{
            transform: 'rotate(' + i * 18 + 'deg) translateY(-32px)',
            opacity: i / 20 < value ? 0.59 : 0.19,
          }}
        />
      ))}
      <span style={{ transform: 'rotate(' + value * 360 + 'deg) translateY(-32px)' }} />
    </div>
  )
}

function coordinates(e: PointerEvent) {
  const rect = e.currentTarget.getBoundingClientRect()
  return { x: ((e.clientX - rect.x) * 340) / rect.width, y: ((e.clientY - rect.y) * 340) / rect.height }
}
type Props = {
  navigating?: boolean
  value: Theme
  change: (next: Theme) => void
  onClose: () => void
  x: number
  y: number
}
let remembered = 0
export function ThemeCard({ value, change, onClose, x, y, navigating }: Props) {
  const global = useUI((s) => s.data.settings.appearance)
  const [page, setPage] = useState(remembered)
  const stack = useRef<Theme[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const dragging = useRef<
    { index: number; dx: number; dy: number; base: string; precise?: RGB } | undefined
  >(undefined)
  const colors = value.colors
  const count = colors.length
  const chosen = colors[0] || '#6cbad9'
  const wheel = value.wheel ?? 'analogous'
  const primaryRGB = value.extended?.[0]
  const points = colors.map((c, i) => padPoint(c, value.extended?.[i]))
  const left = clamp(x + 14, 8, innerWidth - 363)
  const top = clamp(y - 249, 14, Math.max(8, innerHeight - 522))
  const mark = clamp(y - top, 18, 477)
  function close() {
    if (closing.current) return
    closing.current = true
    const el = ref.current
    if (
      !el ||
      !get().data.settings.animations ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      onClose()
      return
    }
    const anim = el.animate(
      [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(.03)', opacity: 0 },
      ],
      { duration: 148, easing: 'ease-in', fill: 'forwards' },
    )
    anim.onfinish = onClose
  }
  function colorsWith(
    { colors: list, extended }: Pick<Theme, 'colors' | 'extended'>,
    arrangement = wheel,
  ) {
    change({
      ...value,
      colors: list,
      extended,
      darkFill: undefined,
      palette: undefined,
      semantic: undefined,
      material: undefined,
      vibrant: !!list.length,
      angle: 135,
      wheel: arrangement,
      accent: paletteAccent(list[0] ?? '#8389ff', extended?.[0]),
    })
  }
  useLayoutEffect(() => {
    if (navigating) close()
  }, [navigating])
  function move(e: PointerEvent) {
    const drag = dragging.current
    if (!drag) return
    const { x, y } = coordinates(e)
    const turn = angles(count, wheel)[drag.index] ?? 0
    const primary = padColor(x + drag.dx, y + drag.dy, drag.base, turn, drag.precise)
    colorsWith(arrangeFill(primary.hex, Math.max(1, count), wheel, primary.srgb))
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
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
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.stopImmediatePropagation()
        e.preventDefault()
        const last = stack.current.pop()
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
  function remember() {
    stack.current.push(cloneTheme(value))
    if (stack.current.length > 60) stack.current.shift()
  }
  function turnPage(delta: number) {
    remembered = (page + delta + paints.length) % paints.length
    setPage(remembered)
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
        onPointerDownCapture={remember}
        style={{ left, top, transformOrigin: '1.5px ' + mark + 'px' }}
      >
        <div className="theme-container">
          <div className="pad">
            <div
              className="dot-sheet"
              onPointerDown={(e) => {
                const index = (e.target as HTMLElement).dataset.handle
                if (e.button !== 0) return
                const pt = coordinates(e)
                const n = index === undefined ? 0 : Number(index)
                const anchor = index === undefined ? pt : points[n]
                dragging.current = {
                  index: n,
                  dx: anchor.x - pt.x,
                  dy: anchor.y - pt.y,
                  base: chosen,
                  precise: primaryRGB,
                }
                e.currentTarget.setPointerCapture(e.pointerId)
                if (index === undefined) move(e)
              }}
              onPointerMove={move}
              onLostPointerCapture={() => {
                dragging.current = undefined
              }}
            >
              <svg className="pad-grid" width="340" height="340" aria-hidden="true">
                <defs>
                  <pattern id="pad-dots" width={17} height={17} patternUnits="userSpaceOnUse">
                    {Array.from({ length: 16 }, (_, i) => (
                      <circle
                        key={i}
                        cx={2.125 + (i % 4) * 4.25}
                        cy={2.125 + Math.floor(i / 4) * 4.25}
                        r=".62"
                        fill="currentColor"
                      />
                    ))}
                  </pattern>
                </defs>
                <rect width="340" height="340" fill="url(#pad-dots)" />
              </svg>
              {points.length > 1 && (
                <svg width="340" height="340" viewBox="0 0 340 340">
                  <polyline
                    points={points.map(({ x, y }) => x + ',' + y).join(' ')}
                    fill="none"
                    stroke="currentColor"
                    opacity=".35"
                    strokeWidth="1.6"
                    strokeDasharray="2 4"
                    strokeLinecap="round"
                  />
                </svg>
              )}
              {!count && <p>Tap to pick a color for this space</p>}
              {points.map(({ x, y }, i) => (
                <button
                  key={i}
                  data-handle={i}
                  className="pad-knob"
                  style={{ left: x, top: y, background: displayColor(colors[i], value.extended?.[i]) }}
                  aria-label={'Adjust color ' + (i + 1)}
                  onKeyDown={(e) => {
                    if (!e.key.startsWith('Arrow')) return
                    e.preventDefault()
                    remember()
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
            <div className="pad-options">
              {(
                [
                  ['auto', 'Auto', Sparkles],
                  ['light', 'Light', Sun],
                  ['dark', 'Dark', Moon],
                ] as const
              ).map(([id, name, Icon]) => (
                <IconButton
                  key={id}
                  label={name}
                  data-tip={name === 'Auto' ? 'Automatic Appearance' : name + ' Appearance'}
                  aria-pressed={global === id}
                  onClick={() =>
                    update((d) => {
                      d.data.settings.appearance = id
                    })
                  }
                >
                  <Icon
                    size={17}
                    fill={id === 'light' ? 'none' : 'currentColor'}
                    strokeWidth={id === 'light' ? 2 : 1.6}
                  />
                </IconButton>
              ))}
            </div>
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
                disabled={count >= 3 || (count === 1 && fromHex(chosen, primaryRGB).s < 0.001)}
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
            <IconButton label="Previous colors" onClick={() => turnPage(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <div className="paint-swatches" key={page}>
              {paints[page].map((color, index) => {
                const fill = arrangeFill(color, page === 1 ? 3 : 1)
                const list = fill.colors.map((c, i) => displayColor(c, fill.extended?.[i]))
                return (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    aria-label={'Preset ' + (index + 1)}
                    aria-pressed={chosen === color && count === list.length}
                    style={{
                      background:
                        page === 1
                          ? 'linear-gradient(135deg in oklab,' + list.slice(0, 2).join(',') + ')'
                          : color,
                    }}
                    onClick={() => colorsWith(fill, 'analogous')}
                  />
                )
              })}
            </div>
            <IconButton label="Next colors" onClick={() => turnPage(1)}>
              <ChevronRight size={16} />
            </IconButton>
          </div>
          <div className="texture-controls">
            <Intensity
              value={value.intensity}
              change={(intensity) =>
                change({
                  ...value,
                  intensity,
                  darkFill: value.darkFill && { ...value.darkFill, intensity },
                })
              }
            />
            <Grain
              value={value.grain}
              change={(grain) =>
                change({ ...value, grain, darkFill: value.darkFill && { ...value.darkFill, grain } })
              }
            />
          </div>
        </div>
      </div>
    </div>
  )
}

export function ThemePicker({ id, navigating }: { id: string; navigating: boolean }) {
  const s = useUI()
  const space = s.data.spaces.find((v) => v.id === id)
  const initial = space?.theme ?? THEMES.Lilac
  function close() {
    organize('Change Theme', (s) => {
      if (s.panel?.kind === 'theme' && s.panel.spaceId === id) hidePanel(s)
    })
  }
  return (
    <ThemeCard
      value={s.themePreview ?? initial}
      change={(next) =>
        update((d) => {
          d.themePreview = next
        })
      }
      onClose={close}
      navigating={navigating}
      x={s.anchor?.x ?? (s.layout.sidebarHidden ? 7 : s.layout.sidebarWidth)}
      y={s.anchor?.y ?? 168}
    />
  )
}
