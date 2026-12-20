import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import {
  Ban,
  Braces,
  ChevronDown,
  Lightbulb,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { useBoostHistory } from './boostHistory'
import { hostOf } from '../../shared/urls'
import { clamp } from '../../shared/colors'
import { current, dismiss, request, update, useUI } from '../store'
import { IconButton, LineEdit } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { confirm, execute } from '../browser/actions'
import { BoostWheel } from './BoostWheel'
import { BoostCode } from './BoostCode'

// Arc 1.178.2 uses the system face, then nineteen specific Mac families.
// Keep a CSS fallback for each, without copying any platform fonts.
const fonts = [
  ['System', '-apple-system, BlinkMacSystemFont, Arial, sans-serif'],
  ['Helvetica Neue', '"Helvetica Neue", Arial, sans-serif'],
  ['Avenir', 'Avenir, "Avenir Next", "Inter", sans-serif'],
  ['Futura', 'Futura, "Century Gothic", "Inter", sans-serif'],
  ['DIN Alternate', '"DIN Alternate", "Arial Narrow", "Inter Tight", sans-serif'],
  ['Arial Rounded MT Bold', '"Arial Rounded MT Bold", ui-rounded, sans-serif'],
  ['PT Mono', '"PT Mono", Menlo, monospace'],
  ['Courier', 'Courier, "Courier New", monospace'],
  ['Times New Roman', '"Times New Roman", serif'],
  ['Charter', 'Charter, Georgia, serif'],
  ['Baskerville', 'Baskerville, "Times New Roman", serif'],
  ['Hoefler Text', '"Hoefler Text", Georgia, serif'],
  ['Palatino', 'Palatino, "Palatino Linotype", serif'],
  ['Chalkboard', 'Chalkboard, "Chalkboard SE", cursive'],
  ['SignPainter', 'SignPainter, "SignPainter-HouseScript", cursive'],
  ['Snell Roundhand', '"Snell Roundhand", cursive'],
  ['Papyrus', 'Papyrus, fantasy'],
  ['Apple Chancery', '"Apple Chancery", cursive'],
  ['Luminari', 'Luminari, fantasy'],
  ['Wingdings', 'Wingdings, "Zapf Dingbats", fantasy'],
] as const
const neutral = {
  hue: 0,
  darkOffset: undefined,
  strength: undefined,
  saturation: 100,
  brightness: 100,
  contrast: 100,
  invert: false,
}
type Control = 'advanced' | 'size' | 'case'
const sizes = [60, 70, 80, 90, 100, 110, 120, 130, 150, 175, 200]

export function BoostEditor({ id }: { id: string }) {
  const s = useUI()
  const { page, profile } = current(s)
  const b = s.data.boosts.find((v) => v.id === id)
  const [top, setTop] = useState(Math.max(8, Math.min(215, innerHeight - 598)))
  const [right, setRight] = useState(10)
  const [code, widen] = useState(false)
  const [rename, renaming] = useState(false)
  const [control, open] = useState<Control>()
  const { edit, canUndo, undo, startGesture } = useBoostHistory(b)
  const panel = useRef<HTMLDivElement>(null)
  const width = code ? 480 : 183
  const zapping = !!s.editingZap && !s.picker && !code
  const height = 588
  const valid = !!b && !!page && b.host === hostOf(page.url) && profile.id === b.profileId
  useEffect(() => {
    if (!valid) dismiss()
  }, [valid])
  useEffect(() => {
    function constrain() {
      setRight((x) => clamp(x, 6, Math.max(6, innerWidth - width - 6)))
      setTop((y) => clamp(y, 6, Math.max(6, innerHeight - height - 6)))
    }
    constrain()
    window.addEventListener('resize', constrain)
    return () => window.removeEventListener('resize', constrain)
  }, [width])
  useEffect(() => {
    const close = (event: Event) => {
      if (!(event.target as Element)?.closest?.('.boost-flyout,.popup-action')) open(undefined)
    }
    const esc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !control) return
      event.preventDefault()
      open(undefined)
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', esc)
    }
  }, [control])
  if (!b || !page) return null
  const boost = b
  const noTint =
    b.strength === undefined &&
    !b.invert &&
    b.brightness === 100 &&
    b.contrast === 100 &&
    b.saturation === 100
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
    e.currentTarget.setPointerCapture(e.pointerId)
    function move(event: globalThis.PointerEvent) {
      setRight(clamp(right + x - event.clientX, 6, innerWidth - width - 6))
      setTop(clamp(top + event.clientY - y, 6, Math.max(6, innerHeight - height - 6)))
    }
    function release() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('pointerup', release)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointercancel', release)
    window.addEventListener('pointerup', release)
  }
  function zap(picker = false) {
    update((d) => {
      d.editingZap = !d.editingZap
      d.picker = d.editingZap && picker
      d.pickedSelector = undefined
    })
  }
  async function menu() {
    const action = await request('menu', {
      items: [
        { id: 'rename', label: 'Rename this Boost…' },
        { id: 'random', label: 'Shuffle' },
        { id: 'reset', label: 'Reset all Edits' },
        { id: 'delete', label: 'Delete this Boost' },
        {},
        { id: 'list', label: 'All Boosts…' },
      ],
    })
    if (action === 'rename') renaming(true)
    if (action === 'random')
      edit({
        hue: Math.random() * 360,
        strength: 0.15 + Math.random() * 0.8,
        darkOffset: Math.random() * 150 - 50,
        font: fonts[Math.floor(Math.random() * fonts.length)][1],
      })
    if (action === 'reset')
      edit({
        ...neutral,
        hidden: [],
        css: '',
        js: '',
        jsEnabled: false,
        font: '',
        size: 100,
        case: 'none',
      })
    if (action === 'delete')
      confirm(
        'Delete this Boost?',
        'This will remove your edits from ' + boost.host + '.',
        'Delete Boost',
        'boost',
        id,
      )
    if (action === 'list') execute('boosts')
  }
  function size(step: number) {
    const next = step > 0 ? sizes.find((n) => n > boost.size) : sizes.findLast((n) => n < boost.size)
    if (next) edit({ size: next })
  }
  const leftOffset = Math.min(0, right - 33.5) + Math.max(0, 33.5 - (innerWidth - right - width))
  const sliders = [
    ['contrast', 'Contrast'],
    ['brightness', 'Brightness'],
    ['saturation', 'Original Saturation'],
  ] as const
  const codes = code ? (
    <BoostCode
      b={b}
      back={() => {
        widen(false)
        if (s.editingZap) zap()
      }}
      edit={edit}
      pick={() => zap(true)}
    />
  ) : null
  return (
    <div
      className={'boost-editor' + (code ? ' code' : '') + (zapping ? ' zapping' : '')}
      style={{ top: zapping ? 'min(' + top + 'px,max(6px,100vh - 662px))' : top, right, width, height }}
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
            <IconButton label="Done" onClick={dismiss}>
              <SystemSymbol name="boostClose">
                <span className="boost-close">
                  <X size={10} strokeWidth={3.3} />
                </span>
              </SystemSymbol>
            </IconButton>
            {rename ? (
              <LineEdit
                label="Boost name"
                value={b.name}
                save={(name) => {
                  edit({ name })
                  renaming(false)
                }}
                cancel={() => renaming(false)}
              />
            ) : (
              <button className="boost-title" onClick={() => void menu()}>
                <span className="truncate">{b.name}</span>
                <SystemSymbol name="boostMenu">
                  <ChevronDown size={18} strokeWidth={2.3} />
                </SystemSymbol>
              </button>
            )}
            <IconButton label="Undo" disabled={!canUndo} onClick={undo}>
              <SystemSymbol name="boostUndo">
                <RotateCcw size={16} />
              </SystemSymbol>
            </IconButton>
          </header>
          <div className="boost-body">
            <BoostWheel boost={b} edit={edit} record={startGesture} />
            <div className="boost-color-actions">
              <IconButton
                label="Invert lightness"
                className={b.invert ? 'is-on' : ''}
                onClick={() => edit({ invert: !b.invert })}
              >
                <SystemSymbol name="boostInvert">
                  <Lightbulb size={17} />
                </SystemSymbol>
              </IconButton>
              <IconButton
                label="Advanced color controls"
                className={'popup-action ' + (control === 'advanced' ? 'is-on' : '')}
                onClick={() => popup('advanced')}
              >
                <SystemSymbol name="boostAdvanced">
                  <SlidersHorizontal size={16} />
                </SystemSymbol>
              </IconButton>
              <IconButton
                label="Reset to original colors"
                disabled={noTint}
                onClick={() => edit(neutral)}
              >
                <SystemSymbol name="boostReset">
                  <Ban size={16} />
                </SystemSymbol>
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
                        max={200}
                        value={b[key]}
                        onDoubleClick={() => edit({ [key]: 100 })}
                        onPointerDown={startGesture}
                        onKeyDown={startGesture}
                        onChange={(e) => edit({ [key]: Number(e.target.value) }, false)}
                        style={{
                          background:
                            'linear-gradient(to right,#b5b5b6 ' +
                            b[key] / 2 +
                            '%,#d5d5d7 ' +
                            b[key] / 2 +
                            '%)',
                        }}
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
              <button
                data-tip="Change text size"
                className={'popup-action ' + (control === 'size' ? 'is-on' : '')}
                onClick={() => popup('size')}
              >
                {b.size === 100 ? 'Size' : b.size + '%'}
              </button>
              <button
                data-tip="Change text case"
                className={'popup-action ' + (control === 'case' ? 'is-on' : '')}
                onClick={() => popup('case')}
                style={{ textTransform: b.case }}
              >
                Case
              </button>
              {control === 'size' && (
                <div className="boost-flyout boost-size">
                  <IconButton
                    label="Decrease text size"
                    onClick={() => size(-1)}
                    disabled={b.size <= 60}
                  >
                    <Minus size={16} />
                  </IconButton>
                  <button onClick={() => edit({ size: 100 })}>{b.size}%</button>
                  <IconButton
                    label="Increase text size"
                    onClick={() => size(1)}
                    disabled={b.size >= 200}
                  >
                    <Plus size={16} />
                  </IconButton>
                </div>
              )}
              {control === 'case' && (
                <div className="boost-flyout boost-case">
                  {(['none', 'lowercase', 'uppercase', 'capitalize'] as const).map((value) => (
                    <button
                      key={value}
                      className="menu-line"
                      aria-pressed={b.case === value}
                      onClick={() => {
                        edit({ case: value })
                        open(undefined)
                      }}
                    >
                      {value === 'none'
                        ? 'Original'
                        : value === 'capitalize'
                          ? 'Title Case'
                          : value === 'lowercase'
                            ? 'lowercase'
                            : 'UPPERCASE'}
                    </button>
                  ))}
                </div>
              )}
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
                <SystemSymbol name="boostZap">
                  <svg width="10.5" height="16" viewBox="0 0 10.5 16" fill="currentColor" aria-hidden>
                    <path d="M7.26.36C7.69-.17 8.43.1 8.2.86L5.45 7h4.39c.64 0 .84.47.43.99l-7.02 7.66c-.44.52-1.16.25-.94-.5L5.05 9H.66C.03 9-.18 8.54.23 8Z" />
                  </svg>
                </SystemSymbol>
              )}
            </button>
            <button
              className="boost-wide"
              data-tip="Code"
              onClick={() => {
                if (s.editingZap) zap()
                widen(true)
              }}
            >
              Code
              <SystemSymbol name="boostCode">
                <Braces size={17} />
              </SystemSymbol>
            </button>
          </div>
        </>
      )}
      {s.picker && (
        <div className="zap-help">
          Click an element to copy its selector
          <kbd>Esc</kbd>
        </div>
      )}
    </div>
  )
}
