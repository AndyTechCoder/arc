import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Ellipsis, Search, X } from 'lucide-react'
import {
  COMMANDS,
  keyFor,
  keyStroke,
  matchingShortcut,
  shortcutText,
  validShortcut,
  type Command,
} from '../../shared/commands'
import { get, isMac, patchWorkspace, present, request, update, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { Card, Choice, Row, Sheet } from './Fields'

const descriptions: Record<string, string> = {
  newTab: 'Search the web, open a URL, or switch to a tab.',
  location: 'Edit the current address or enter a command.',
  switcher: 'Return to a recently used tab. Hold Control and press Tab to cycle.',
  sidebar: 'Hide your sidebar or pin it in place.',
  split: 'Open a second page alongside the current one.',
  close: 'Archive a Today tab or close the page in a Pinned tab.',
  reopen: 'Return the most recently archived tab to the sidebar.',
  clearToday: 'Move unpinned tabs in this Space to the Archive.',
  capture: 'Select a region of the current page to copy or save.',
  pin: 'Move the selected tab between Pinned and Today.',
  joinMeeting: 'Open the current or next video call from a Calendar Favorite.',
  favorite: 'Make a tab available across all Spaces in this Profile.',
  copy: 'Copy the current page’s address to the clipboard.',
  little: 'Look something up in a small separate window.',
  boost: 'Create or edit this website’s colors, type, and CSS.',
  zoomIn: 'Make everything on this site larger.',
  zoomOut: 'Make everything on this site smaller.',
  find: 'Search the contents of the current page.',
}

const sorted = COMMANDS.slice().sort((a, b) => a.title.localeCompare(b.title))
const label = (key: string) => (key ? shortcutText(key, isMac()) : '---')
function matches(c: Command, shortcut: string, query: string) {
  if (!query) return true
  const lower = query.toLowerCase()
  const aliases = shortcut
    .replace('Mod', isMac() ? 'command' : 'control')
    .replace('Ctrl', 'control')
    .replace('Alt', 'option')
    .replaceAll('+', ' ')
    .toLowerCase()
  const keys = lower
    .replaceAll('cmd', 'command')
    .replaceAll('ctrl', 'control')
    .replaceAll('alt', 'option')
    .replaceAll('+', ' ')
  return (
    c.title.toLowerCase().includes(lower) ||
    c.aliases?.includes(lower) ||
    aliases.includes(keys) ||
    label(shortcut).toLowerCase().includes(lower)
  )
}

export function Shortcuts() {
  const target = useUI((s) => s.settingsSection.split('/')[1])
  const [selected, select] = useState<Command | undefined>(() => sorted.find((c) => c.id === target))
  const [filter, search] = useState('')
  useEffect(() => {
    const action = target && sorted.find((c) => c.id === target)
    if (action) {
      select(action)
      search(action.title)
    }
  }, [target])
  const [warning, warn] = useState('')
  const [replace, ask] = useState<{ conflict: Command; key: string }>()
  const [reset, confirm] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const prefs = useUI((s) => s.data.settings)
  const recording = useUI((s) => s.shortcutRecording)
  const key = selected ? keyFor(selected.id, prefs.shortcuts, isMac()) : ''
  const actions = sorted.filter((c) => matches(c, keyFor(c.id, prefs.shortcuts, isMac()), filter))
  const priority = selected
    ? (prefs.priorities[selected.id] ?? (isMac() && selected.id === 'fullscreen' ? 'web' : 'browser'))
    : 'browser'
  function stop() {
    update((s) => {
      s.shortcutRecording = undefined
    })
    void request('captureKeys', false)
  }
  function apply(id: string, newKey: string, displace?: string) {
    patchWorkspace((d) => {
      const values = d.settings.shortcuts
      if (displace) values[displace] = ''
      if (newKey === keyFor(id, {}, isMac())) delete values[id]
      else values[id] = newKey
    })
    warn('')
    ask(undefined)
  }
  function assign(id: string, newKey: string) {
    const clash = newKey && matchingShortcut(id, newKey, get().data.settings.shortcuts, isMac())
    stop()
    if (clash) ask({ conflict: clash, key: newKey })
    else apply(id, newKey)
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
      if (['Mod+Q', 'Mod+H', 'Mod+M'].includes(stroke) && isMac()) {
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
        { id: 'reset', label: 'Reset All Shortcuts…' },
        {},
        { id: 'extensions', label: 'Manage Extensions…' },
      ],
    })
    if (result === 'remove' && selected) assign(selected.id, '')
    if (result === 'reset') confirm(true)
    if (result === 'extensions') void request('command', { id: 'extensions' })
  }
  return (
    <>
      <Card>
        <Row label="Start with the basics">
          <button className="pref-button" onClick={() => present({ kind: 'shortcuts' })}>
            Learn the Essential Shortcuts
          </button>
        </Row>
      </Card>
      <Card className="shortcuts-panel">
        <label className="shortcut-search">
          <Search size={14} />
          <input
            ref={input}
            type="search"
            aria-label="Search shortcuts"
            placeholder="Type a feature name or shortcut (like “Command E”)"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          {filter && (
            <IconButton
              label="Clear"
              onClick={() => {
                search('')
                input.current?.focus()
              }}
            >
              <X size={12} />
            </IconButton>
          )}
        </label>
        <div className="shortcut-grid">
          <div className="shortcut-rows">
            <h3>Default Shortcuts</h3>
            {actions.map((c) => (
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
                <button className="keycap" aria-label={'Record ' + c.title} onClick={() => record(c)}>
                  {recording === c.id ? '…' : label(keyFor(c.id, prefs.shortcuts, isMac()))}
                </button>
              </div>
            ))}
            {!actions.length && <div className="pref-none">No matching shortcuts</div>}
          </div>
          <div className="shortcut-detail">
            <div className="shortcut-graphic">
              <span className="keycap">{selected ? label(keyFor(selected.id, {}, isMac())) : '⌘'}</span>
              <ArrowRight size={13} />
              <button
                disabled={!selected}
                className={'keycap record-key' + (recording ? ' recording' : '')}
                onClick={() => (recording ? stop() : selected && record(selected))}
                aria-label="Record Shortcut"
              >
                {selected ? (recording ? 'Type…' : label(key)) : 'K'}
              </button>
            </div>
            <h2>{selected?.title ?? 'Custom Shortcuts'}</h2>
            <p>
              {recording
                ? 'Press your shortcut now. Escape cancels and Delete clears.'
                : selected
                  ? (descriptions[selected.id] ?? 'Click the key above to change this shortcut.')
                  : 'Select a shortcut on the left to customize it.'}
            </p>
            {warning && <small role="alert">{warning}</small>}
            {selected && !!key && (
              <>
                <Choice
                  label="Shortcut priority"
                  value={priority}
                  onChange={(v) =>
                    patchWorkspace((d) => {
                      d.settings.priorities[selected.id] = v as typeof priority
                    })
                  }
                >
                  <option value="web">Prefer Websites</option>
                  <option value="both">Use Both</option>
                  <option value="browser">Prefer Arc</option>
                </Choice>
                <small>
                  {priority === 'web'
                    ? 'Websites receive this shortcut first.'
                    : priority === 'both'
                      ? 'If a website uses the shortcut, press it again to use it in Arc.'
                      : 'When shortcuts conflict, Arc wins.'}
                </small>
              </>
            )}
            <div className="shift-bottom">
              <button
                className="pref-button"
                disabled={!selected || key === keyFor(selected.id, {}, isMac())}
                onClick={() => selected && assign(selected.id, keyFor(selected.id, {}, isMac()))}
              >
                Reset Shortcut to Default
              </button>
              <IconButton label="More Shortcut Options" onClick={() => void menu()}>
                <Ellipsis size={16} />
              </IconButton>
            </div>
          </div>
        </div>
      </Card>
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
              onClick={() => apply(selected.id, replace.key, replace.conflict.id)}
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
