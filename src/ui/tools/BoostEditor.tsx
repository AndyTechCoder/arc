import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { Ban, Braces, ChevronDown, Lightbulb, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import {
  boostFonts as fonts,
  caseLabels,
  nextCase,
  nextSize,
  restingStrength,
  hasBoostEdits,
  shuffleBoost,
  neutralBoostColors as neutral,
  originalBoostEdits,
  tintFor,
} from '../../shared/boost'
import { useBoostHistory } from './boostHistory'
import { hostOf } from '../../shared/urls'
import { clamp } from '../../shared/colors'
import { current, dismiss, get, request, showToast, update, useUI } from '../store'
import { IconButton, LineEdit } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { confirm, execute } from '../browser/actions'
import { BoostWheel } from './BoostWheel'
import { BoostCode } from './BoostCode'

type Control = 'advanced'

export function BoostEditor({ id, fresh }: { id: string; fresh?: boolean }) {
  const s = useUI()
  const { page, profile } = current(s)
  const b = s.data.boosts.find((v) => v.id === id)
  const [top, setTop] = useState(Math.max(8, Math.min(215, innerHeight - 598)))
  const [right, setRight] = useState(10)
  const [code, widen] = useState(false)
  const [rename, renaming] = useState(false)
  const [saved, markSaved] = useState(!fresh)
  const edited = !!b && hasBoostEdits(b)
  useEffect(() => {
    if (edited) markSaved(true)
  }, [edited])
  const [control, open] = useState<Control>()
  const { edit, canUndo, undo, startGesture } = useBoostHistory(b)
  const panel = useRef<HTMLDivElement>(null)
  const width = code ? 480 : 183
  const zapping = !!s.editingZap && !s.picker && !code
  const height = 588
  const overPeek = s.libraryPreview?.section === 'boosts'
  const panelTop = zapping ? 'min(' + top + 'px,max(6px,100vh - 662px))' : top + 'px'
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
        { id: 'rename', label: 'Rename this Boost…', disabled: !saved },
        { id: 'random', label: 'Shuffle' },
        { id: 'reset', label: 'Reset all Edits', disabled: !edited },
        { id: 'delete', label: 'Delete this Boost', disabled: !saved },
        {},
        { id: 'list', label: 'All Boosts…' },
      ],
    })
    const active = get().panel
    if (active?.kind !== 'boost' || active.id !== boost.id) return
    if (action === 'rename' && saved) renaming(true)
    if (action === 'random' || (action === 'reset' && edited)) {
      const look = action === 'random' ? shuffleBoost() : originalBoostEdits()
      edit(look)
      if (look.size !== boost.size) showToast({ message: look.size + '%', click: 'dismiss' })
    }
    if (action === 'delete' && saved)
      confirm(
        'Delete this Boost?',
        'This will remove your edits from ' + boost.host + '.',
        'Delete Boost',
        'boost',
        id,
      )
    if (action === 'list') execute('boosts')
  }
  function cycleSize() {
    const size = nextSize(boost.size)
    edit({ size })
    showToast({ message: size + '%', click: 'dismiss' })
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
      className={
        'boost-editor' +
        (code ? ' code' : '') +
        (zapping ? ' zapping' : '') +
        (overPeek ? ' over-peek' : '')
      }
      style={{ top: overPeek ? 'max(110px,' + panelTop + ')' : panelTop, right, width, height }}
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
                        max={100}
                        value={b[key] / 2}
                        onDoubleClick={() => edit({ [key]: 100 })}
                        onPointerDown={startGesture}
                        onKeyDown={startGesture}
                        onChange={(e) =>
                          edit(
                            {
                              ...(b.strength === undefined && {
                                hue: 0,
                                darkOffset: undefined,
                                strength: restingStrength,
                              }),
                              [key]: 2 * Number(e.target.value),
                            },
                            false,
                          )
                        }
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
              <button data-tip="Change text size" data-size={b.size} onClick={cycleSize}>
                {b.size === 100 ? 'Size' : b.size + '%'}
              </button>
              <button
                data-tip="Change text case"
                data-case={b.case}
                aria-label={b.case === 'none' ? 'Case' : 'Case: ' + b.case}
                onClick={() => edit({ case: nextCase(b.case) })}
              >
                {caseLabels[b.case]}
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
