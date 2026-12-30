import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Command as CommandIcon, Ellipsis, Search, X } from 'lucide-react'
import {
  shortcutConflicts,
  keyFor,
  defaultPriorityFor,
  keyStroke,
  modifierParts,
  modifiers,
  shortcutText,
  shortcutParts,
  validShortcut,
} from '../../shared/commands'
import { get, isMac, patchWorkspace, request, update, useUI } from '../store'
import { IconButton, Toggle } from '../common/Controls'
import { Choice, preference, Sheet, useSheetClose } from './Fields'
import {
  conflictMessage,
  shortcutCatalog,
  description,
  matches,
  type ShortcutAction,
} from './shortcutCatalog'
import { ShortcutSmile } from './ShortcutSmile'

const label = (key: string) => (key ? shortcutText(key, isMac()) : '---')
const outlines: Record<string, string> = {
  '⌃': 'M6.5 16.5L16 7l9.5 9.5',
  '⇧': 'M16 4L4 16h6v10h12V16h6Z',
  '⌥': 'M4 6h6l11 20h7 M20 6h8',
  '=': 'M7.8 12.4h16.4 M7.8 19.6h16.4',
}
function KeyPicture({ symbol }: { symbol: string }) {
  if (symbol === '⌘') return <CommandIcon size={27} strokeWidth={2.9} />
  if (symbol === 'smile') return <ShortcutSmile />
  if (outlines[symbol])
    return (
      <svg width="32" height="32" viewBox="0 0 32 32">
        <path
          d={outlines[symbol]}
          fill="none"
          stroke="currentColor"
          strokeWidth="4.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  if (symbol === 'W')
    return (
      <svg width="30" height="25" viewBox="0 0 30 25">
        <path
          d="M2.6 3L8 22.2L14.75 3L21.3 22.2L27.4 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="4.15"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    )
  return <span style={{ fontSize: symbol.length > 3 ? 13 : symbol.length > 1 ? 17 : 27 }}>{symbol}</span>
}
function keyPictures(key: string, held: string[], empty: boolean) {
  if (empty) return ['⌘', 'smile']
  if (held.length) return modifierParts(held, isMac())
  if (!key) return ['', '']
  return shortcutParts(key, isMac())
}

function strokeInput(event: KeyboardEvent) {
  return {
    code: event.code,
    key: event.key,
    meta: event.metaKey,
    control: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
  }
}

// Time and horizontal displacement of the first large key. The whole row
// moves together, including the overshoot as the spring settles.
const shake = [
  [0, 0],
  [12, 2],
  [33, 10],
  [56, 17],
  [73, 18],
  [102, 12],
  [120, 4],
  [142, -4],
  [153, -10],
  [178, -11],
  [200, -7],
  [222, 0],
  [245, 4],
  [274, 6],
  [308, 4],
  [331, 0],
  [365, -2],
  [434, 0],
]

function restartRing(event: { currentTarget: HTMLButtonElement }) {
  // Crossing the edge of a recording chip restarts the quiet half second.
  for (const motion of event.currentTarget.getAnimations({ subtree: true }))
    if (motion instanceof CSSAnimation && motion.animationName === 'shortcut-ring')
      motion.currentTime = 0
}

export function Shortcuts() {
  const target = useUI((s) => s.settingsSection.split('/')[1])
  const spaces = useUI((s) => s.data.spaces)
  const prefs = useUI((s) => s.data.settings)
  const recording = useUI((s) => s.shortcutRecording)
  const catalog = useMemo(() => shortcutCatalog(spaces), [spaces])
  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog])
  const conflicts = useMemo(() => shortcutConflicts(prefs.shortcuts, isMac()), [prefs.shortcuts])
  const [selection, select] = useState<string | undefined>(target)
  const selected = selection ? byId.get(selection) : undefined
  const [filter, search] = useState('')
  const [held, setHeld] = useState<string[]>([])
  const [warning, warn] = useState('')
  const [menuTarget, showMenu] = useState<string>()
  const [reset, confirm] = useState(false)
  const closeReset = useSheetClose(() => confirm(false))
  const input = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const keyRow = useRef<HTMLDivElement>(null)
  const key = selected ? keyFor(selected.id, prefs.shortcuts, isMac()) : ''
  const hasChanges = Object.keys(prefs.shortcuts).length > 0 || Object.keys(prefs.priorities).length > 0
  const customized = (id: string) =>
    Object.hasOwn(prefs.shortcuts, id) || Object.hasOwn(prefs.priorities, id)
  const hasOverride = !!selected && customized(selected.id)
  const hasConflict = !!selected && conflicts.has(selected.id)
  const visible = catalog.filter(
    (c) =>
      (isMac() || (c.id !== 'hideArc' && c.id !== 'hideOthers')) &&
      matches(c, keyFor(c.id, prefs.shortcuts, isMac()), filter, isMac()),
  )
  const changes = visible.filter((c) => customized(c.id))
  const actions = visible.filter((c) => !c.more && !customized(c.id))
  const others = visible.filter((c) => c.more && !customized(c.id))
  useEffect(() => {
    // Enter from a conflict hint with the detail pane selected, but keep
    // the unfiltered list at the top. A later Space rename must not erase a search.
    if (target) {
      select(target)
      search('')
    }
  }, [target])
  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [filter])
  useLayoutEffect(() => {
    const row = keyRow.current
    if (
      !row ||
      !hasConflict ||
      !prefs.animations ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const duration = shake.at(-1)![0]
    const motion = row.animate(
      shake.map(([time, x]) => ({
        transform: 'translateX(' + x + 'px)',
        offset: time / duration,
      })),
      duration,
    )
    motion.id = 'shortcut-conflict'
    return () => motion.cancel()
  }, [selection, key, hasConflict, prefs.animations])
  const priority = selected
    ? (prefs.priorities[selected.id] ?? defaultPriorityFor(selected.id, isMac()))
    : 'browser'
  function stop() {
    setHeld([])
    update((s) => {
      s.shortcutRecording = undefined
    })
    void request('captureKeys', false)
  }
  function assign(id: string, newKey: string, resetPriority = false) {
    stop()
    patchWorkspace((d) => {
      const values = d.settings.shortcuts
      if (resetPriority) delete d.settings.priorities[id]
      if (newKey === keyFor(id, {}, isMac())) delete values[id]
      else values[id] = newKey
    })
    warn('')
  }
  function clearConflicts(id: string) {
    stop()
    patchWorkspace((d) => {
      const values = d.settings.shortcuts
      for (const other of shortcutConflicts(values, isMac()).get(id) ?? []) {
        if (keyFor(other, {}, isMac())) values[other] = ''
        else delete values[other]
      }
    })
  }
  function record(cmd: ShortcutAction) {
    select(cmd.id)
    setHeld([])
    warn('')
    update((s) => {
      s.shortcutRecording = cmd.id
    })
    void request('captureKeys', true)
  }
  useEffect(() => {
    if (!recording) return
    const listen = (event: KeyboardEvent) => {
      event.stopPropagation()
      event.preventDefault()
      if (event.isComposing || event.repeat) return
      const input = strokeInput(event)
      const stroke = keyStroke(input, isMac(), 'record')
      if (!stroke || event.type === 'keyup') {
        setHeld(modifiers(input, isMac()))
        return
      }
      if (stroke === 'Escape') {
        stop()
        warn('')
        return
      }
      if (stroke === 'Backspace' || stroke === 'Delete') {
        assign(recording, '')
        return
      }
      if (!validShortcut(stroke)) {
        warn('Use a modifier key with a letter or number, or a function key.')
        return
      }
      if (stroke === 'Mod+Q' && isMac()) {
        warn('macOS reserves this shortcut.')
        return
      }
      assign(recording, stroke)
    }
    const cancel = (event: Event) => {
      if (!(event.target as Element)?.closest?.('.record-key')) stop()
    }
    window.addEventListener('keydown', listen, true)
    window.addEventListener('keyup', listen, true)
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', listen, true)
      window.removeEventListener('keyup', listen, true)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('blur', stop)
      void request('captureKeys', false)
    }
  }, [recording])
  useEffect(
    () => () => {
      if (get().shortcutRecording) stop()
    },
    [],
  )
  async function menu(context?: ShortcutAction) {
    const action = context ?? selected
    const id = action?.id
    const key = id && keyFor(id, prefs.shortcuts, isMac())
    const count = id && conflicts.get(id)?.length
    if (context) showMenu(context.id)
    const result = await request('menu', {
      items: [
        { id: 'remove', label: 'Remove Shortcut', disabled: !key },
        ...(count
          ? [
              {
                id: 'conflict',
                label: count === 1 ? 'Remove Conflicting Shortcut' : 'Remove Conflicting Shortcuts',
              },
            ]
          : []),
        ...(context
          ? [{ id: 'restore', label: 'Reset Shortcut to Default', disabled: !customized(context.id) }]
          : [
              {},
              { id: 'reset', label: 'Reset All Shortcuts', disabled: !hasChanges },
              { id: 'extensions', label: 'Extension Shortcuts…' },
            ]),
      ],
    }).finally(() => showMenu(undefined))
    if (result === 'remove' && id) assign(id, '')
    if (result === 'conflict' && id) clearConflicts(id)
    if (result === 'restore' && id) assign(id, keyFor(id, {}, isMac()), true)
    if (result === 'reset') confirm(true)
    if (result === 'extensions') void request('command', { id: 'extensionShortcuts' })
  }
  function row(c: ShortcutAction) {
    const display = label(keyFor(c.id, prefs.shortcuts, isMac()))
    const capturing = recording === c.id
    const selectedRow = selected?.id === c.id
    const collision = conflictMessage(
      display,
      (conflicts.get(c.id) ?? []).map((id) => {
        const other = byId.get(id)
        return other?.detail ?? other?.title ?? id
      }),
    )
    return (
      <div
        key={c.id}
        className={
          'shortcut-row' + (selectedRow ? ' selected' : '') + (menuTarget === c.id ? ' menu-open' : '')
        }
        onContextMenu={(e) => {
          e.preventDefault()
          void menu(c)
        }}
      >
        <button
          className="shortcut-name"
          aria-pressed={selectedRow}
          onClick={() => {
            select(c.id)
            warn('')
          }}
        >
          {c.title}
        </button>
        {collision && (
          <button
            className="shortcut-conflict"
            aria-label={collision}
            data-tip={collision}
            data-tip-conflict=""
            onClick={() => void menu(c)}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M7 .4a6.6 6.6 0 1 0 0 13.2A6.6 6.6 0 1 0 7 .4ZM6.04 3.9a.96.96 0 1 1 1.92 0L7.7 7.65a.7.7 0 0 1-1.4 0ZM7 9.25a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9Z"
              />
            </svg>
          </button>
        )}
        <button
          className={'keycap' + (capturing ? ' recording' : '')}
          data-length={display.length > 11 ? 'long' : display.length > 6 ? 'medium' : undefined}
          aria-label={'Record ' + c.title}
          aria-pressed={capturing}
          aria-description={
            capturing ? 'Press your shortcut now. Escape cancels and Delete clears.' : collision
          }
          data-tip={capturing ? undefined : collision}
          data-tip-conflict={collision ? '' : undefined}
          onPointerEnter={capturing ? restartRing : undefined}
          onPointerLeave={capturing ? restartRing : undefined}
          onClick={() => record(c)}
        >
          {display}
        </button>
      </div>
    )
  }
  const pictures = keyPictures(key, held, !selected)
  const isNumbered = selected?.id.startsWith('index:')
  const defaultPriority = defaultPriorityFor(selected?.id ?? '', isMac())
  const controls = (
    <div ref={keyRow} className="shortcut-pictures" data-count={pictures.length} aria-hidden="true">
      {pictures.map((symbol, i) => (
        <span className="big-key" key={i}>
          <KeyPicture symbol={symbol} />
        </span>
      ))}
    </div>
  )
  return (
    <>
      <div className="shortcut-basics">
        Start with the basics
        <button onClick={() => void request('essentialShortcuts', undefined)}>
          <span aria-hidden="true">
            <CommandIcon size={8.5} strokeWidth={2.2} />
          </span>
          Learn the Essential Shortcuts
        </button>
      </div>
      <div className="shortcut-grid">
        <section className="shortcuts-panel" aria-label="Keyboard shortcuts">
          <label className="shortcut-search">
            <Search size={14.5} strokeWidth={2.5} />
            <input
              ref={input}
              type="search"
              aria-label="Search shortcuts"
              spellCheck={false}
              placeholder={
                isMac()
                  ? 'Type a feature name or shortcut (like “Command E”)'
                  : 'Type a feature name or shortcut (like “Control E”)'
              }
              value={filter}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && visible.length) {
                  e.preventDefault()
                  scroller.current?.querySelector<HTMLButtonElement>('.shortcut-name')?.focus()
                }
              }}
            />
            {filter && (
              <IconButton
                label="Clear"
                onClick={() => {
                  search('')
                  input.current?.focus()
                }}
              >
                <X size={9} strokeWidth={2.7} />
              </IconButton>
            )}
          </label>
          <div
            className="shortcut-rows"
            ref={scroller}
            onKeyDown={(e) => {
              if (
                e.metaKey ||
                e.ctrlKey ||
                e.altKey ||
                e.shiftKey ||
                !['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)
              )
                return
              const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.shortcut-row'))
              const row = (e.target as HTMLElement).closest<HTMLElement>('.shortcut-row')
              if (!row) return
              const i = rows.indexOf(row)
              e.preventDefault()
              const target =
                (
                  { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 } as Record<
                    string,
                    number
                  >
                )[e.key] ?? i
              if (target < 0) return input.current?.focus()
              const current = (e.target as HTMLElement).matches('.keycap')
              const right = e.key === 'ArrowRight' || (e.key !== 'ArrowLeft' && current)
              const item = rows[target]
              if (!item) return
              item
                .querySelector<HTMLButtonElement>(right ? '.keycap' : '.shortcut-name')
                ?.focus({ preventScroll: true })
              item.scrollIntoView({ block: 'nearest' })
              select([...changes, ...actions, ...others][target].id)
              warn('')
            }}
          >
            {changes.length > 0 && (
              <>
                <h3>Customized Shortcuts</h3>
                {changes.map(row)}
              </>
            )}
            {actions.length > 0 && (
              <>
                <h3>Default Shortcuts</h3>
                {actions.map(row)}
              </>
            )}
            {others.length > 0 && (
              <>
                <h3>More Shortcuts</h3>
                {others.map(row)}
              </>
            )}
            {!visible.length && <div className="pref-none">No matching shortcuts</div>}
          </div>
        </section>
        <div className="shortcut-detail">
          <div className="shortcut-description">
            {selected ? (
              <button
                className={
                  'record-key' +
                  (recording ? ' recording' : '') +
                  (!key && !held.length ? ' unassigned' : '')
                }
                onClick={() => (recording ? stop() : record(selected))}
                aria-label="Record Shortcut"
              >
                {controls}
              </button>
            ) : (
              controls
            )}
            <h2>{selected?.detail ?? selected?.title ?? 'Custom Shortcuts'}</h2>
            <p>
              {selected
                ? description(selected.id, prefs)
                : 'Change shortcuts for your favorite actions, and even choose whether Arc or a website takes priority.'}
            </p>
            {warning && <small role="alert">{warning}</small>}
            {selected &&
              !!key &&
              !['hideArc', 'hideOthers', 'minimize', 'findReplace'].includes(selected.id) && (
                <div className="shortcut-priority">
                  <Choice
                    label="Shortcut priority"
                    value={priority}
                    onChange={(v) =>
                      patchWorkspace((d) => {
                        if (v === defaultPriority) delete d.settings.priorities[selected.id]
                        else d.settings.priorities[selected.id] = v as typeof priority
                      })
                    }
                  >
                    <option value="web">Prefer Websites</option>
                    <option value="both">Use Both</option>
                    <option value="browser">Prefer Arc</option>
                  </Choice>
                  <p>
                    {priority === 'web'
                      ? 'When shortcuts conflict, the website wins.'
                      : priority === 'both'
                        ? 'Press this shortcut once to use the website’s shortcut. Press it twice to use Arc’s shortcut.'
                        : 'When shortcuts conflict, Arc wins.'}
                  </p>
                </div>
              )}
            {isNumbered && (
              <div className="shortcut-options">
                {selected?.id === 'index:9' && (
                  <div>
                    <Toggle
                      label="Switch to ninth tab."
                      checked={prefs.ninthItem}
                      onChange={(v) => preference('ninthItem', v)}
                    />
                    Switch to ninth tab.
                  </div>
                )}
                <div>
                  <Toggle
                    label="Include Favorites in ordering."
                    checked={prefs.includeFavorites}
                    onChange={(v) => preference('includeFavorites', v)}
                  />
                  Include Favorites in ordering.
                </div>
              </div>
            )}
            {selected?.id === 'capture' && (
              <div className="shortcut-options">
                <div>
                  <Toggle
                    label="Hold modifiers to capture"
                    checked={prefs.captureGesture}
                    onChange={(v) => preference('captureGesture', v)}
                  />
                  Hold {isMac() ? 'Command' : 'Control'} and Shift to start a Capture.
                </div>
              </div>
            )}
          </div>
          <div className="shortcut-footer">
            {selected ? (
              <button
                className="pref-button"
                disabled={!hasOverride}
                onClick={() => assign(selected.id, keyFor(selected.id, {}, isMac()), true)}
              >
                Reset Shortcut to Default
              </button>
            ) : (
              <button className="pref-button" disabled={!hasChanges} onClick={() => confirm(true)}>
                Reset All Shortcuts
              </button>
            )}
            <IconButton label="More Shortcut Options" onClick={() => void menu()}>
              <Ellipsis size={15} strokeWidth={2} />
            </IconButton>
          </div>
        </div>
      </div>
      {reset && (
        <Sheet title="Reset all shortcuts?" close={closeReset}>
          <p>Your custom shortcuts and priorities will be removed.</p>
          <div className="actions">
            <button className="secondary" onClick={closeReset}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                patchWorkspace((d) => {
                  d.settings.shortcuts = {}
                  d.settings.priorities = {}
                })
                closeReset()
              }}
            >
              Reset All Shortcuts
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}
