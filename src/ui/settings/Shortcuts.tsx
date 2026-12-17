import { useEffect, useRef, useState } from 'react'
import { Command as CommandIcon, Ellipsis, Search, X } from 'lucide-react'
import {
  shortcutActions,
  keyFor,
  defaultPriorityFor,
  keyStroke,
  matchingShortcut,
  shortcutText,
  shortcutParts,
  validShortcut,
  type Command,
} from '../../shared/commands'
import { get, isMac, patchWorkspace, present, request, update, useUI } from '../store'
import { IconButton, Toggle } from '../common/Controls'
import { Choice, preference, Sheet } from './Fields'
import { primaryActions, extraActions, description, matches } from './shortcutCatalog'

const label = (key: string) => (key ? shortcutText(key, isMac()) : '---')
function KeyPicture({ symbol }: { symbol: string }) {
  if (symbol === '⌘') return <CommandIcon size={27} strokeWidth={2.9} />
  if (symbol === 'smile')
    return (
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        stroke="currentColor"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      >
        <path d="M7.7 3v8.5M18.3 3v8.5M3 21q3 2.8 10 2.8t10-2.8" />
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
function keyPictures(key: string, recording: boolean, empty: boolean) {
  if (empty) return ['⌘', 'smile']
  if (recording) return ['…', '']
  if (!key) return ['', '']
  return shortcutParts(key, isMac())
}

export function Shortcuts() {
  const target = useUI((s) => s.settingsSection.split('/')[1])
  const [selected, select] = useState<Command | undefined>(() =>
    shortcutActions.find((c) => c.id === target),
  )
  const [filter, search] = useState('')
  useEffect(() => {
    const action = target && shortcutActions.find((c) => c.id === target)
    if (action) {
      select(action)
      search(action.title)
    }
  }, [target])
  const [warning, warn] = useState('')
  const [replace, ask] = useState<{ conflict: Command; key: string; resetPriority: boolean }>()
  const [reset, confirm] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const prefs = useUI((s) => s.data.settings)
  const recording = useUI((s) => s.shortcutRecording)
  const key = selected ? keyFor(selected.id, prefs.shortcuts, isMac()) : ''
  const hasChanges = Object.keys(prefs.shortcuts).length > 0 || Object.keys(prefs.priorities).length > 0
  const hasOverride =
    !!selected &&
    (Object.hasOwn(prefs.shortcuts, selected.id) || Object.hasOwn(prefs.priorities, selected.id))
  const keep = (c: Command) =>
    (isMac() || (c.id !== 'hideArc' && c.id !== 'hideOthers')) &&
    matches(c, keyFor(c.id, prefs.shortcuts, isMac()), filter, isMac())
  const actions = primaryActions.filter(keep)
  const others = extraActions.filter(keep)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [filter])
  const priority = selected
    ? (prefs.priorities[selected.id] ?? defaultPriorityFor(selected.id, isMac()))
    : 'browser'
  function stop() {
    update((s) => {
      s.shortcutRecording = undefined
    })
    void request('captureKeys', false)
  }
  function apply(id: string, newKey: string, displace?: string, resetPriority = false) {
    patchWorkspace((d) => {
      const values = d.settings.shortcuts
      if (resetPriority) delete d.settings.priorities[id]
      if (displace) values[displace] = ''
      if (newKey === keyFor(id, {}, isMac())) delete values[id]
      else values[id] = newKey
    })
    warn('')
    ask(undefined)
  }
  function assign(id: string, newKey: string, resetPriority = false) {
    const clash = newKey && matchingShortcut(id, newKey, get().data.settings.shortcuts, isMac())
    stop()
    if (clash) ask({ conflict: clash, key: newKey, resetPriority })
    else apply(id, newKey, undefined, resetPriority)
  }
  function record(cmd: Command) {
    select(cmd)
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
      const stroke = keyStroke(
        {
          code: event.code,
          key: event.key,
          meta: event.metaKey,
          control: event.ctrlKey,
          alt: event.altKey,
          shift: event.shiftKey,
        },
        isMac(),
      )
      if (!stroke) return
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
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', listen, true)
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
  async function menu() {
    const result = await request('menu', {
      items: [
        { id: 'remove', label: 'Remove Shortcut', disabled: !selected || !key },
        {},
        { id: 'reset', label: 'Reset All Shortcuts', disabled: !hasChanges },
        { id: 'extensions', label: 'Extension Shortcuts…' },
      ],
    })
    if (result === 'remove' && selected) assign(selected.id, '')
    if (result === 'reset') confirm(true)
    if (result === 'extensions') void request('command', { id: 'extensionShortcuts' })
  }
  function row(c: Command) {
    const display = label(keyFor(c.id, prefs.shortcuts, isMac()))
    const capturing = recording === c.id
    return (
      <div key={c.id} className={'shortcut-row' + (selected === c ? ' selected' : '')}>
        <button
          className="shortcut-name"
          aria-pressed={selected === c}
          onClick={() => {
            select(c)
            warn('')
          }}
        >
          {c.title}
        </button>
        <button
          className={'keycap' + (capturing ? ' recording' : '')}
          data-length={display.length > 11 ? 'long' : display.length > 6 ? 'medium' : undefined}
          aria-label={'Record ' + c.title}
          onClick={() => record(c)}
        >
          {capturing ? '…' : display}
        </button>
      </div>
    )
  }
  const pictures = keyPictures(key, !!recording, !selected)
  const isNumbered = selected?.id.startsWith('index:')
  const defaultPriority = defaultPriorityFor(selected?.id ?? '', isMac())
  const controls = (
    <div className="shortcut-pictures" data-count={pictures.length} aria-hidden="true">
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
        <button onClick={() => present({ kind: 'shortcuts' })}>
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
                if (e.key === 'ArrowDown' && (actions.length || others.length)) {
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
              select([...actions, ...others][target])
              warn('')
            }}
          >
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
            {!actions.length && !others.length && <div className="pref-none">No matching shortcuts</div>}
          </div>
        </section>
        <div className="shortcut-detail">
          <div className="shortcut-description">
            {selected ? (
              <button
                className={
                  'record-key' +
                  (recording ? ' recording' : '') +
                  (!key && !recording ? ' unassigned' : '')
                }
                onClick={() => (recording ? stop() : record(selected))}
                aria-label="Record Shortcut"
              >
                {controls}
              </button>
            ) : (
              controls
            )}
            <h2>{selected?.title ?? 'Custom Shortcuts'}</h2>
            <p>
              {recording
                ? 'Press your shortcut now. Escape cancels and Delete clears.'
                : selected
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
      {selected && replace && (
        <Sheet title="Shortcut already in use" close={() => ask(undefined)}>
          <p>
            {label(replace.key)} is assigned to “{replace.conflict.title}”. Move it to “{selected.title}
            ”?
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => ask(undefined)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => apply(selected.id, replace.key, replace.conflict.id, replace.resetPriority)}
            >
              Replace
            </button>
          </div>
        </Sheet>
      )}
      {reset && (
        <Sheet title="Reset all shortcuts?" close={() => confirm(false)}>
          <p>Your custom shortcuts and priorities will be removed.</p>
          <div className="actions">
            <button className="secondary" onClick={() => confirm(false)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                patchWorkspace((d) => {
                  d.settings.shortcuts = {}
                  d.settings.priorities = {}
                })
                confirm(false)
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
