import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Ban,
  Braces,
  ChevronDown,
  Lightbulb,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  X,
  Zap,
} from 'lucide-react'
import type { Boost } from '../../shared/types'
import { hostOf } from '../../shared/urls'
import { clamp } from '../../shared/colors'
import {
  current,
  dismiss,
  liveViews,
  notifyError,
  patchWorkspace,
  request,
  update,
  useUI,
} from '../store'
import { IconButton, LineEdit } from '../common/Controls'
import { confirm, execute } from '../browser/actions'
import { BoostWheel } from './BoostWheel'
import { BoostCode } from './BoostCode'

const fonts = [
  ['System', '-apple-system, BlinkMacSystemFont, Arial, sans-serif'],
  ['Rounded', 'ui-rounded, "Arial Rounded MT Bold", sans-serif'],
  ['Serif', 'ui-serif, Georgia, serif'],
  ['Monospace', 'ui-monospace, Menlo, monospace'],
  ['Helvetica Neue', '"Helvetica Neue", Arial, sans-serif'],
  ['Avenir Next', '"Avenir Next", "Inter", sans-serif'],
  ['Arial', 'Arial, sans-serif'],
  ['Courier', '"Courier New", monospace'],
  ['Baskerville', 'Baskerville, serif'],
  ['Georgia', 'Georgia, serif'],
  ['Times New Roman', '"Times New Roman", serif'],
  ['Palatino', 'Palatino, serif'],
  ['American Typewriter', '"American Typewriter", Cambria, serif'],
  ['Chalkboard', 'Chalkboard, cursive'],
  ['Bradley Hand', '"Bradley Hand", cursive'],
  ['Snell Roundhand', '"Snell Roundhand", cursive'],
  ['Futura', 'Futura, sans-serif'],
  ['Cochin', 'Cochin, serif'],
  ['Papyrus', 'Papyrus, fantasy'],
  ['Webdings', 'Webdings, fantasy'],
]
const neutral = {
  hue: 0,
  darkOffset: undefined,
  strength: undefined,
  saturation: 100,
  brightness: 100,
  contrast: 100,
  invert: false,
}
type Control = 'advanced' | 'size' | 'case' | 'hidden'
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
  const previous = useRef<Boost[]>([])
  const changed = useRef(b)
  const ignore = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const width = code ? 480 : 183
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
    const view = page ? liveViews.get(page.id) : undefined
    if (!view || !s.editingZap) return
    void view.send('zap', true).catch(notifyError)
    return () => {
      if (view.isConnected) void view.send('zap', false).catch(() => {})
    }
  }, [s.editingZap, page?.id])
  useEffect(() => {
    const last = changed.current
    if (!ignore.current && last && b && last.hidden.length !== b.hidden.length)
      previous.current.push(last)
    ignore.current = false
    changed.current = b
  }, [b])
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
  function remember() {
    if (previous.current.at(-1) !== boost) previous.current.push(boost)
    if (previous.current.length > 125) previous.current.shift()
  }
  function edit(part: Partial<Boost>, record = true) {
    if (record) remember()
    ignore.current = true
    patchWorkspace((d) => {
      const found = d.boosts.find((v) => v.id === id)
      if (found) Object.assign(found, { enabled: true }, part)
    })
  }
  function undo() {
    const last = previous.current.pop()
    if (last) edit({ ...neutral, ...last }, false)
  }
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
  const leftOffset = Math.min(0, right - 27)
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
      className={'boost-editor' + (code ? ' code' : '')}
      style={{ top, right, width, height: Math.min(height, innerHeight - 12) }}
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
              <span className="boost-close">
                <X size={9} strokeWidth={3} />
              </span>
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
                <ChevronDown size={16} />
              </button>
            )}
            <IconButton
              label="Undo"
              disabled={!previous.current.length && !b.hidden.length}
              onClick={undo}
            >
              <RotateCcw size={16} />
            </IconButton>
          </header>
          <div className="boost-body">
            <BoostWheel boost={b} edit={edit} record={remember} />
            <div className="boost-color-actions">
              <IconButton
                label="Invert lightness"
                className={b.invert ? 'is-on' : ''}
                onClick={() => edit({ invert: !b.invert })}
              >
                <Lightbulb size={17} />
              </IconButton>
              <IconButton
                label="Advanced color controls"
                className={'popup-action ' + (control === 'advanced' ? 'is-on' : '')}
                onClick={() => popup('advanced')}
              >
                <SlidersHorizontal size={16} />
              </IconButton>
              <IconButton
                label="Reset to original colors"
                disabled={noTint}
                onClick={() => edit(neutral)}
              >
                <Ban size={16} />
              </IconButton>
              {control === 'advanced' && (
                <div className="boost-flyout advanced-colors" style={{ marginLeft: leftOffset }}>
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
                        onPointerDown={remember}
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
                  title={title}
                  key={font}
                  aria-pressed={b.font === font}
                  style={{
                    fontFamily: font,
                    fontWeight: [3, 4, 5, 11, 13].includes(i) ? 650 : 490,
                    fontStyle: i === 14 || i === 15 || i === 17 ? 'italic' : 'normal',
                  }}
                  onClick={() => edit({ font: b.font === font ? '' : font })}
                >
                  {i === 19 ? '♈︎♋︎' : 'Aa'}
                </button>
              ))}
            </div>
            <div className="boost-text-controls">
              <button
                className={'popup-action ' + (control === 'size' ? 'is-on' : '')}
                onClick={() => popup('size')}
              >
                {b.size === 100 ? 'Size' : b.size + '%'}
              </button>
              <button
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
            <div className="boost-zap">
              <button className={'boost-wide ' + (s.editingZap ? 'is-on' : '')} onClick={() => zap()}>
                {s.editingZap ? 'Zapping…' : 'Zap'}
                <Zap size={16} fill="currentColor" strokeWidth={1.5} />
              </button>
              {!!b.hidden.length && (
                <button
                  className="boost-hidden-count popup-action"
                  aria-label="Zapped elements"
                  onClick={() => popup('hidden')}
                >
                  {b.hidden.length}
                </button>
              )}
              {control === 'hidden' && (
                <div className="boost-flyout boost-hidden">
                  {b.hidden.map((path, i) => (
                    <button
                      key={path + i}
                      title={path}
                      aria-label={'Restore ' + path}
                      onClick={() => {
                        edit({ hidden: b.hidden.filter((_, j) => j !== i) })
                        if (b.hidden.length === 1) open(undefined)
                      }}
                    >
                      <span className="truncate">{path}</span>
                      <Undo2 size={13} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button className="boost-wide" onClick={() => widen(true)}>
              Code
              <Braces size={17} />
            </button>
          </div>
        </>
      )}
      {s.editingZap && (
        <div className="zap-help">
          {s.picker ? 'Click an element to copy its selector' : 'Click an element to zap it'}
          <kbd>Esc</kbd>
        </div>
      )}
    </div>
  )
}
