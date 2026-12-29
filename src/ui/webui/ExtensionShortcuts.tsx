import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Pencil, X } from 'lucide-react'
import { actionFor, keyStroke, shortcutText } from '../../shared/commands'
import {
  extensionKeys,
  namedExtensionCommands,
  validExtensionStroke,
} from '../../shared/extensionActions'
import type { Profile } from '../../shared/types'
import type { ExtensionInfo } from '../../shared/bridge'
import { get, isMac, request, update, useUI } from '../store'
import { editProfile } from './Rows'
import { ExtensionIcon } from './ExtensionCard'

export function ExtensionShortcuts({
  items,
  profile,
  query,
}: {
  items: ExtensionInfo[]
  profile: Profile
  query: string
}) {
  const custom = useUI((s) => s.data.settings.shortcuts)
  const keys = extensionKeys(items, custom, isMac(), profile.extensionShortcuts)
  const visible = items.filter(
    (item) =>
      !item.disabled &&
      (item.action || item.commands?.length) &&
      item.name.toLowerCase().includes(query),
  )
  function assign(id: string, stroke: string) {
    editProfile(profile.id, (p) => {
      const assigned = (p.extensionShortcuts ??= {})
      assigned[id] = stroke
      if (p.importedGlobalShortcuts && p.importedGlobalShortcuts[id] !== stroke)
        delete p.importedGlobalShortcuts[id]
    })
  }
  return (
    <div className="ex-commands">
      {visible.map((item) => {
        const commands = [
          ...(item.action
            ? [{ id: item.id, name: undefined, description: 'Activate the extension', label: item.name }]
            : []),
          ...namedExtensionCommands(item).map(({ id, name, description }) => ({
            id,
            name,
            description,
            label: item.name + ' ' + description,
          })),
        ]
        return (
          <section key={item.id} className="ex-card ex-command" aria-label={item.name}>
            <div className="ex-detail-title">
              <ExtensionIcon item={item} size={20} />
              <h2 dir="auto">{item.name}</h2>
            </div>
            {commands.map((command) => (
              <ShortcutRow
                key={command.id}
                command={command}
                item={item}
                profileId={profile.id}
                currentKey={keys.get(command.id) ?? ''}
                saved={profile.importedGlobalShortcuts?.[command.id]}
                assign={(key) => {
                  if (key && (!validExtensionStroke(key, isMac()) || actionFor(key, custom, isMac())))
                    return 'Choose a shortcut that the browser doesn’t use.'
                  if (key && [...keys].some(([id, value]) => id !== command.id && value === key))
                    return 'Another extension already uses this shortcut.'
                  assign(command.id, key)
                  return ''
                }}
              />
            ))}
          </section>
        )
      })}
      {!visible.length && (
        <p className="ws-none" role="status">
          {query ? 'No results found' : 'No extensions have keyboard shortcuts.'}
        </p>
      )}
    </div>
  )
}

function ShortcutRow({
  item,
  profileId,
  command,
  currentKey,
  saved,
  assign,
}: {
  item: ExtensionInfo
  profileId: string
  command: { id: string; name?: string; description: string; label: string }
  currentKey: string
  saved?: string
  assign: (key: string) => string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, warn] = useState('')
  const [editing, edit] = useState(false)
  const id = 'extension:' + command.id
  const [pending, setPending] = useState(false)
  const global = !!command.name && item.globalCommands?.includes(command.name)
  const hint = command.name && saved && validExtensionStroke(saved, isMac()) ? saved : undefined
  function dismiss() {
    warn('')
    editProfile(profileId, (p) => {
      if (p.importedGlobalShortcuts && p.importedGlobalShortcuts[command.id] === hint)
        delete p.importedGlobalShortcuts[command.id]
    })
  }
  useEffect(() => {
    // A granted system binding is authoritative. Revoking it later must
    // not bring the old suggestion back.
    if (global && hint) dismiss()
  }, [global, hint, profileId, command.id])
  async function changeScope(enabled: boolean) {
    if (!command.name || !currentKey || pending) return
    setPending(true)
    warn('')
    try {
      await request('extensions', {
        op: 'commandScope',
        profileId,
        id: item.id,
        manager: true,
        scope: { name: command.name, stroke: currentKey, global: enabled },
      })
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not change the shortcut scope.')
    } finally {
      setPending(false)
    }
  }
  function release() {
    if (get().shortcutRecording !== id) return
    update((s) => {
      s.shortcutRecording = undefined
    })
    void request('captureKeys', false)
  }
  useEffect(() => () => release(), [id])
  function start() {
    edit(true)
    update((s) => {
      s.shortcutRecording = id
    })
    void request('captureKeys', true)
  }
  function stop() {
    warn('')
    edit(false)
    release()
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      input.current?.blur()
      return
    }
    const stroke = keyStroke(
      {
        key: e.key,
        code: e.code,
        alt: e.altKey,
        meta: e.metaKey,
        control: e.ctrlKey,
        shift: e.shiftKey,
      },
      isMac(),
    )
    if (!stroke) return
    const message = assign(stroke === 'Backspace' || stroke === 'Delete' ? '' : stroke)
    if (message) warn(message)
    else input.current?.blur()
  }
  const label = currentKey ? shortcutText(currentKey, isMac()).replaceAll('+', ' + ') : 'Not set'
  return (
    <div className="ex-combo">
      <span dir="auto">{command.description}</span>
      <div>
        <label>
          Type a shortcut
          <input
            ref={input}
            aria-label={'Shortcut for ' + command.label}
            readOnly
            onFocus={start}
            onBlur={stop}
            onKeyDown={key}
            value={editing ? 'Type a shortcut' : label}
          />
        </label>
        <button
          className="ws-round"
          aria-label={'Edit ' + command.label + ' shortcut'}
          onClick={() => input.current?.focus()}
        >
          <Pencil size={16} />
        </button>
        <button
          className="ws-round"
          aria-label={'Clear ' + command.label + ' shortcut'}
          disabled={!currentKey}
          onClick={() => assign('')}
        >
          <X size={16} />
        </button>
      </div>
      <label>
        Scope
        <select
          aria-label={'Scope of ' + command.description + ' for ' + item.name}
          disabled={!command.name || !currentKey || pending}
          value={global ? 'global' : 'in'}
          onChange={(e) => void changeScope(e.target.value === 'global')}
        >
          <option value="in">In Arc</option>
          <option value="global">Global</option>
        </select>
      </label>
      {hint && !global && (
        <aside className="ex-global-hint">
          <span>
            <strong>Global in Arc · {shortcutText(hint, true)}</strong>
            {hint === currentKey
              ? 'Choose Global and confirm to use this shortcut in other apps.'
              : 'You can set this shortcut in Arc before enabling it in other apps.'}
          </span>
          {hint !== currentKey && (
            <button
              className="ws-button"
              aria-label={'Use saved shortcut for ' + command.label}
              disabled={pending}
              onClick={() => warn(assign(hint))}
            >
              Use in Arc
            </button>
          )}
          <button
            className="ws-round"
            aria-label={'Dismiss shortcut reminder for ' + command.label}
            disabled={pending}
            onClick={dismiss}
          >
            <X size={16} />
          </button>
        </aside>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
