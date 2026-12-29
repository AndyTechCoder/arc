import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
} from 'react'
import { Ban, Braces, ChevronDown, Lightbulb, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import {
  boostFonts as fonts,
  caseLabels,
  caseCycle,
  sizeCycle,
  nextCase,
  nextSize,
  restingStrength,
  hasBoostEdits,
  neutralBoostColors as neutral,
  tintFor,
} from '../../shared/boost'
import type { Boost } from '../../shared/types'
import type { SystemMasks } from '../../shared/systemSymbols'
import {
  peekClearance,
  peekInset,
  type EditorModel,
  type EditorAction,
  type EditorCommand,
  type PanelInput,
} from '../../shared/boostPanel'
import { clamp } from '../../shared/colors'
import { IconButton } from '../common/IconButton'
import { TextEntry } from '../common/TextEntry'
import { NativeMask } from '../common/NativeMask'
import { BoostWheel } from './BoostWheel'
import { BoostCode } from './BoostCode'

type Control = 'advanced'

const sizeName = (n: number) => (n === 100 ? 'Size' : n + '%')
const sizeNames = sizeCycle.map(sizeName)
const caseNames = caseCycle.map((c) => caseLabels[c])

// Keep each face mounted through repeated clicks. Only the current
// caption contributes text to the button or its accessible name.
function CycleFaces({ labels, current }: { labels: string[]; current: string }) {
  // A shared design may have a size outside the editor's five steps.
  const values = labels.includes(current) ? labels : [...labels, current]
  return values.map((value, i) => (
    <span key={value} data-step={i} data-caption={value} aria-hidden={current !== value}>
      {value === current ? value : null}
    </span>
  ))
}

export function BoostSurface({
  model,
  masks,
  send,
  menu: choose,
  floating,
  inset = 0,
  overPeek,
}: {
  model: EditorModel
  masks?: SystemMasks
  send: (action: EditorAction) => void
  menu: (saved: boolean, edited: boolean) => Promise<string | null>
  floating?: (input: PanelInput) => void
  inset?: number
  overPeek?: 2 | 3
}) {
  const { boost: b, fresh, canUndo, editingZap, picker } = model
  const edit = (patch: Partial<Boost>, single = true) => send({ kind: 'edit', patch, single })
  const command = (command: EditorCommand) => send({ kind: 'command', command })
  const startGesture = () => command('gesture')
  const undo = () => command('undo')
  const [top, setTop] = useState(Math.max(8, Math.min(215, innerHeight - 598)))
  const [right, setRight] = useState(10)
  const moved = useRef(false)
  const [beside, setBeside] = useState(false)
  const below = overPeek && !beside
  const [code, widen] = useState(false)
  const [rename, renaming] = useState(false)
  const [trackingMenu, setTrackingMenu] = useState(false)
  const [saved, markSaved] = useState(!fresh)
  const edited = !!b && hasBoostEdits(b)
  useEffect(() => {
    if (edited) markSaved(true)
  }, [edited])
  const [control, open] = useState<Control>()
  const panel = useRef<HTMLDivElement>(null)
  const width = code ? 480 : 183
  const zapping = editingZap && !picker && !code
  const height = 588
  const panelTop = zapping ? 'min(' + top + 'px,max(6px,100vh - 662px))' : top + 'px'
  useLayoutEffect(() => {
    if (!floating) return
    floating({ kind: 'layout', layout: code ? 'code' : control ? 'advanced' : 'palette' })
  }, [code, control, floating])
  useLayoutEffect(() => {
    if (!floating || code || control !== 'advanced') return
    const surface = panel.current
    if (!surface?.closest('.mac')) return
    const flyout = surface.querySelector<HTMLElement>('.advanced-colors')
    if (!flyout) return
    let frame = 0
    const sync = () => {
      const scale = flyout.getBoundingClientRect().width / flyout.offsetWidth
      const opacity = Number(getComputedStyle(flyout).opacity)
      floating({ kind: 'glass', scale, opacity })
      // Opening the sliders during the editor's own entrance compounds
      // both scales, even after the popover has finished animating.
      if ([...flyout.getAnimations(), ...surface.getAnimations()].some((a) => a.playState === 'running'))
        frame = requestAnimationFrame(sync)
    }
    frame = requestAnimationFrame(sync)
    return () => cancelAnimationFrame(frame)
  }, [code, control, floating, model.dark])
  useLayoutEffect(() => {
    if (floating) return
    function constrain() {
      const inset = peekInset(innerWidth)
      const side =
        overPeek === 3 && innerWidth >= width + inset + 6 && innerHeight < height + peekClearance(3) + 6
      setBeside(side)
      const follow = overPeek === 3 && !moved.current
      setRight((x) => clamp(follow ? (side ? inset : 10) : x, 6, Math.max(6, innerWidth - width - 6)))
      setTop((y) =>
        clamp(follow ? Math.min(215, innerHeight - 598) : y, 6, Math.max(6, innerHeight - height - 6)),
      )
    }
    constrain()
    window.addEventListener('resize', constrain)
    return () => window.removeEventListener('resize', constrain)
  }, [width, floating, overPeek])
  useEffect(() => {
    const close = (event: Event) => {
      // Keep the larger panel and slider state until the title menu
      // actually picks an action. A popup can temporarily take focus.
      if (!(event.target as Element)?.closest?.('.boost-flyout,.popup-action,.boost-title'))
        open(undefined)
    }
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !control) return
      event.preventDefault()
      open(undefined)
    }
    const blur = () => {
      if (!trackingMenu) open(undefined)
    }
    if (floating) window.addEventListener('blur', blur)
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('blur', blur)
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', esc)
    }
  }, [control, floating, trackingMenu])
  const boost = b
  const noTint = !tintFor(b)
  function popup(key: Control) {
    open(control === key ? undefined : key)
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (
      e.button !== 0 ||
      (e.target as Element).closest(
        'button,input,textarea,label,.boost-wheel,.boost-flyout,.boost-code-wrap',
      )
    )
      return
    e.preventDefault()
    const x = e.clientX,
      y = e.clientY
    const sx = e.screenX,
      sy = e.screenY
    floating?.({ kind: 'drag' })
    e.currentTarget.setPointerCapture(e.pointerId)
    function move(event: globalThis.PointerEvent) {
      if (floating) return floating({ kind: 'move', x: event.screenX - sx, y: event.screenY - sy })
      moved.current = true
      setRight(clamp(right + x - event.clientX, 6, innerWidth - width - 6))
      setTop(clamp(top + event.clientY - y, 6, Math.max(6, innerHeight - height - 6)))
    }
    function release() {
      floating?.({ kind: 'end' })
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('pointerup', release)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointercancel', release)
    window.addEventListener('pointerup', release)
  }
  function zap() {
    command('zap')
  }
  async function menu() {
    if (trackingMenu) return
    setTrackingMenu(true)
    let action: string | null
    try {
      action = await choose(saved, edited)
    } finally {
      setTrackingMenu(false)
    }
    if (!action) return
    open(undefined)
    if (action === 'rename' && saved) renaming(true)
    if (
      action === 'random' ||
      action === 'list' ||
      (action === 'reset' && edited) ||
      (action === 'delete' && saved)
    )
      command(action)
  }
  function cycleSize() {
    edit({ size: nextSize(boost.size) })
  }
  const leftOffset = floating
    ? inset - 33.5
    : Math.min(0, right - 33.5) + Math.max(0, 33.5 - (innerWidth - right - width))
  const sliders = [
    ['contrast', 'Contrast'],
    ['brightness', 'Brightness'],
    ['saturation', 'Original Saturation'],
  ] as const
  function adjust(key: (typeof sliders)[number][0], amount: number) {
    if (boost[key] === 2 * amount) return
    edit(
      {
        ...(boost.strength === undefined && {
          hue: 0,
          darkOffset: undefined,
          strength: restingStrength,
        }),
        [key]: 2 * amount,
      },
      false,
    )
  }
  const codes = code ? (
    <BoostCode
      model={model}
      masks={masks}
      back={() => {
        widen(false)
        if (editingZap) zap()
      }}
      send={send}
    />
  ) : null
  return (
    <div
      className={
        'boost-editor' +
        (code ? ' code' : '') +
        (zapping ? ' zapping' : '') +
        (below ? ' over-peek' : '')
      }
      style={
        floating
          ? { top: 0, right: inset, width, height }
          : ({
              '--peek-clearance': overPeek && peekClearance(overPeek) + 'px',
              top: below ? 'max(var(--peek-clearance),' + panelTop + ')' : panelTop,
              right,
              width,
              height,
            } as CSSProperties)
      }
      role="dialog"
      aria-label="Boost Editor"
      ref={panel}
      onPointerDown={drag}
    >
      {code ? (
        codes
      ) : (
        <>
          <header className="boost-head">
            <IconButton label="Done" onClick={() => command('done')}>
              <NativeMask image={masks?.boostClose} name="boostClose">
                <span className="boost-close">
                  <X size={10} strokeWidth={3.3} />
                </span>
              </NativeMask>
            </IconButton>
            {rename ? (
              <TextEntry
                label="Boost name"
                value={b.name}
                save={(name) => {
                  edit({ name })
                  renaming(false)
                }}
                cancel={() => renaming(false)}
              />
            ) : (
              <button
                className="boost-title"
                aria-haspopup="menu"
                aria-expanded={trackingMenu}
                onClick={() => void menu()}
              >
                <span className="truncate">{b.name}</span>
                <NativeMask image={masks?.boostMenu} name="boostMenu">
                  <ChevronDown size={18} strokeWidth={2.3} />
                </NativeMask>
              </button>
            )}
            <IconButton label="Undo" disabled={!canUndo} onClick={undo}>
              <NativeMask image={masks?.boostUndo} name="boostUndo">
                <RotateCcw size={16} />
              </NativeMask>
            </IconButton>
          </header>
          <div className="boost-body">
            <BoostWheel boost={b} edit={edit} record={startGesture} />
            <div className="boost-color-actions">
              <IconButton
                label="Invert lightness"
                aria-pressed={b.invert}
                className={b.invert ? 'is-on' : ''}
                onClick={() => edit({ invert: !b.invert })}
              >
                <NativeMask image={masks?.boostInvert} name="boostInvert">
                  <Lightbulb size={17} />
                </NativeMask>
              </IconButton>
              <IconButton
                label="Advanced color controls"
                aria-expanded={control === 'advanced'}
                className={'popup-action ' + (control === 'advanced' ? 'is-on' : '')}
                onClick={() => popup('advanced')}
              >
                <NativeMask image={masks?.boostAdvanced} name="boostAdvanced">
                  <SlidersHorizontal size={16} />
                </NativeMask>
              </IconButton>
              <IconButton
                label="Reset to original colors"
                disabled={noTint}
                onClick={() => edit(neutral)}
              >
                <NativeMask image={masks?.boostReset} name="boostReset">
                  <Ban size={16} />
                </NativeMask>
              </IconButton>
              {control === 'advanced' && (
                <div
                  className="boost-flyout advanced-colors"
                  style={{ '--tip-offset': leftOffset + 'px' } as CSSProperties}
                >
                  {sliders.map(([key, title]) => (
                    <label key={key}>
                      {title}
                      <input
                        type="range"
                        aria-label={title}
                        min={0}
                        max={100}
                        step={0.5}
                        value={b[key] / 2}
                        onDoubleClick={() => edit({ [key]: 100 })}
                        onPointerDown={startGesture}
                        onKeyDown={(e) => {
                          startGesture()
                          // Match Arc's ten-point increments. Keep pointer input
                          // precise and avoid snapping existing, imported values.
                          if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
                          const up = e.key === 'ArrowUp' || e.key === 'ArrowRight'
                          if (!up && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft') return
                          e.preventDefault()
                          adjust(key, clamp(e.currentTarget.valueAsNumber + (up ? 10 : -10), 0, 100))
                        }}
                        onChange={(e) => adjust(key, e.target.valueAsNumber)}
                        style={{ '--progress': b[key] / 2 + '%' } as CSSProperties}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="boost-fonts">
              {fonts.map(([title, font], i) => (
                <button
                  aria-label={title}
                  data-tip={title}
                  key={font}
                  aria-pressed={b.font === font}
                  style={{
                    fontFamily: font,
                    fontWeight: i === 0 ? 500 : 400,
                  }}
                  onClick={() => edit({ font: b.font === font ? '' : font })}
                >
                  {i === 19 ? (
                    <svg
                      aria-hidden
                      width="20"
                      height="11"
                      viewBox="0 0 20 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="0.9"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    >
                      <path d="M3 6 1.3 2.4C1 1.7 2 1.2 2.4 1.9L4.1 5 5.2 1.2C5.6.4 6.5.8 6.3 1.6L5.6 5 7 5.6C7.9 6 7.9 6.7 7.5 7.7L6.6 9.7C5 12.3 1.1 10.5 1 8L1.2 6C1.2 5.3 2.6 5.6 3 6ZM3 6 4.4 7 3.4 8.2" />
                      <path d="M18.5 3.6C16 1.3 10.2 1.9 10.2 5a1.85 1.85 0 1 0 1.8-1.9M10.3 8.4c2.5 2.3 8.3 1.7 8.3-1.4a1.85 1.85 0 1 0-1.8 1.9" />
                    </svg>
                  ) : (
                    'Aa'
                  )}
                </button>
              ))}
            </div>
            <div className="boost-text-controls">
              <button data-tip="Change text size" data-size={b.size} onClick={cycleSize}>
                <CycleFaces labels={sizeNames} current={sizeName(b.size)} />
              </button>
              <button
                data-tip="Change text case"
                data-case={b.case}
                aria-label={b.case === 'none' ? 'Case' : 'Case: ' + b.case}
                onClick={() => edit({ case: nextCase(b.case) })}
              >
                <CycleFaces labels={caseNames} current={caseLabels[b.case]} />
              </button>
            </div>
            <button
              className={'boost-wide boost-zap' + (zapping ? ' is-on' : '')}
              data-tip="Zap"
              aria-label="Zap"
              aria-pressed={zapping}
              onClick={() => zap()}
            >
              Zap
              {b.hidden.length ? (
                <span className="boost-hidden-count">{b.hidden.length}</span>
              ) : (
                <NativeMask image={masks?.boostZap} name="boostZap">
                  <svg width="10.5" height="16" viewBox="0 0 10.5 16" fill="currentColor" aria-hidden>
                    <path d="M7.26.36C7.69-.17 8.43.1 8.2.86L5.45 7h4.39c.64 0 .84.47.43.99l-7.02 7.66c-.44.52-1.16.25-.94-.5L5.05 9H.66C.03 9-.18 8.54.23 8Z" />
                  </svg>
                </NativeMask>
              )}
            </button>
            <button
              className="boost-wide"
              data-tip="Code"
              onClick={() => {
                if (editingZap) zap()
                startGesture()
                widen(true)
              }}
            >
              Code
              <NativeMask image={masks?.boostCode} name="boostCode">
                <Braces size={17} />
              </NativeMask>
            </button>
          </div>
        </>
      )}
      {picker && !floating && <SelectorHelp />}
    </div>
  )
}

export function SelectorHelp() {
  return (
    <div className="zap-help">
      Click an element to copy its selector<kbd>Esc</kbd>
    </div>
  )
}
