import { useEffect, useRef, useState } from 'react'
import { BadgeCheck, ChevronRight, ExternalLink, Puzzle } from 'lucide-react'
import type { SwitchDestination } from '../../shared/arcSwitch'
import { knownBlocker } from '../../shared/contentBlocking'
import { nativeMessagingNotice } from '../../shared/extensionCompatibility'
import { openURL } from '../browser/navigation'
import { CheckBox } from '../common/Controls'
import { dismiss, get, request } from '../store'

type Props = {
  ticket: string
  profile: SwitchDestination
  busy: boolean
  working: (value: boolean) => void
  warn: (value: string) => void
  inform: (value: string) => void
}

export function ReviewExtensions({ ticket, profile, busy, working, warn, inform }: Props) {
  const { id, extensions } = profile
  const [installed, mark] = useState<Record<string, 'off' | 'on'>>({})
  const [checking, check] = useState('')
  const [expanded, expand] = useState('')
  // Keep the selection local to this receipt. Two Profiles can have the
  // same packages but different desired subsets and enabled states.
  const [omitted, omit] = useState(new Set<string>())
  const [failed, fail] = useState(new Set<string>())
  const key = (ext: string) => id + '/' + ext
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    if (expanded !== id) return
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      try {
        const items = await request('extensions', { profileId: id, op: 'list', manager: true })
        if (current !== generation) return
        mark((list) => {
          const next = { ...list }
          for (const k of Object.keys(next)) if (k.startsWith(id + '/')) delete next[k]
          for (const e of items) next[id + '/' + e.id] = e.disabled ? 'off' : 'on'
          return next
        })
      } catch {
        // The main process rechecks the installation before any download.
      }
    }
    void refresh()
    const off = window.arc.on('extensionsChanged', (changed) => {
      if (changed === id) void refresh()
    })
    return () => {
      generation++
      off()
    }
  }, [expanded, id])

  if (!extensions.length) return null
  const pending = extensions.filter((e) => e.store && !installed[key(e.id)])
  const multiple = pending.length > 1
  const selected = pending.filter((e) => !omitted.has(key(e.id)))
  const all = pending.length === selected.length
  // Arc lists active ad blockers separately at import. Disabled packages
  // can still be reviewed and installed without starting them.
  const blockers = pending.filter((e) => e.enabled && knownBlocker(e))
  const included = blockers.filter((e) => !omitted.has(key(e.id)))
  const blockerChoice =
    included.length === 0
      ? 'none'
      : included.length === blockers.length
        ? 'all'
        : included.length === 1
          ? included[0].id
          : 'custom'
  function selectBlocker(choice: string) {
    omit((existing) => {
      const next = new Set(existing)
      for (const e of blockers) {
        if (choice === 'all' || choice === e.id) next.delete(key(e.id))
        else next.add(key(e.id))
      }
      return next
    })
  }
  function select(ids: string[], checked: boolean) {
    omit((existing) => {
      const next = new Set(existing)
      for (const ext of ids) {
        if (checked) next.delete(key(ext))
        else next.add(key(ext))
      }
      return next
    })
  }
  async function review(ids: string[]) {
    if (busy || !ids.length) return
    warn('')
    inform('')
    working(true)
    try {
      let n = 0
      // Only request the next package after the current native dialog
      // succeeds. Cancelling or closing the receipt ends the sequence.
      for (const ext of ids) {
        if (!alive.current) break
        check(ext)
        const result = await request('switchArc', {
          op: 'extension',
          ticket,
          profileId: id,
          id: ext,
        })
        if (!alive.current) break
        if (result.stage === 'error') {
          // Don't repeatedly block the rest of the queue on a missing or
          // unreadable package. A manual retry is always available.
          select([ext], false)
          fail((previous) => new Set(previous).add(key(ext)))
          warn(result.message)
        }
        if (result.stage !== 'installed') break
        mark((list) => ({ ...list, [key(ext)]: result.disabled ? 'off' : 'on' }))
        fail((previous) => {
          const next = new Set(previous)
          next.delete(key(ext))
          return next
        })
        n++
        inform(
          ids.length > 1
            ? n + ' of ' + ids.length + ' extensions installed.'
            : result.name + (result.disabled ? ' is installed and off.' : ' is installed.'),
        )
      }
    } catch {
      warn('Couldn’t open the extension review. Try again in a regular browser window.')
    } finally {
      working(false)
      check('')
    }
  }

  function storePage(extension: string) {
    const spaces = get().data.spaces
    const target =
      spaces.find((s) => s.id === profile.spaceId && s.profileId === id) ??
      spaces.find((s) => s.profileId === id)
    if (!target) return warn('This Profile has no Spaces.')
    dismiss()
    openURL('https://chromewebstore.google.com/detail/' + extension, {
      destination: { spaceId: target.id, zone: 'today' },
    })
  }
  return (
    <details key={id} onToggle={(e) => expand(e.currentTarget.open ? id : '')}>
      <summary>
        <Puzzle size={17} />
        <span>
          Extensions ({extensions.length})
          <small>Review access and reinstall from the Chrome Web Store</small>
        </span>
        <ChevronRight size={14} />
      </summary>
      <p className="switch-extension-info">
        Review requests a signed package from Google using the extension ID. Each needs your approval.
        Extensions that were off stay off. Data and sign-ins stay in Arc.
      </p>
      {extensions.some((e) => e.nativeMessaging) && (
        <p className="switch-extension-info">{nativeMessagingNotice}</p>
      )}
      {blockers.length > 1 && (
        <div className="switch-select switch-blockers">
          <span>
            Ad blockers
            <small>Choose one to avoid slowing down this Profile.</small>
          </span>
          <select
            aria-label="Ad blockers to review"
            value={blockerChoice}
            disabled={busy}
            onChange={(e) => selectBlocker(e.target.value)}
          >
            {blockerChoice === 'custom' && (
              <option value="custom" disabled>
                Custom selection
              </option>
            )}
            <option value="none">Skip imported ad blockers</option>
            {blockers.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
            <option value="all">Use all imported ad blockers</option>
          </select>
        </div>
      )}
      {multiple && (
        <div>
          <span>
            Review in order<small>Cancel any prompt to stop.</small>
          </span>
          <button
            className="switch-link"
            disabled={busy}
            onClick={() =>
              select(
                pending.map((e) => e.id),
                !all,
              )
            }
          >
            {all ? 'Clear selection' : 'Select all'}
          </button>
          <button
            className="secondary"
            disabled={busy || !selected.length}
            onClick={() => review(selected.map((e) => e.id))}
          >
            Review {selected.length}…
          </button>
        </div>
      )}
      {extensions.map((e) => {
        const item = key(e.id)
        const state = installed[item]
        const selectable = multiple && !state && e.store
        const title = (
          <span>
            <strong className="truncate">{e.name}</strong>
            <small>
              {[
                e.pinned && 'Pinned',
                e.openPanel && 'Opens side panel',
                !e.enabled && 'Was disabled',
                e.nativeMessaging && 'Requests native messaging',
                e.store ? e.version : 'Install manually',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {!state && failed.has(item) && (
              <small className="switch-retry">Couldn’t install. Choose Review to retry.</small>
            )}
          </span>
        )
        return (
          <div key={item} className="switch-extension-row">
            {selectable ? (
              <CheckBox
                label={title}
                checked={!omitted.has(item)}
                disabled={busy}
                onChange={(checked) => select([e.id], checked)}
              />
            ) : (
              title
            )}
            {e.store && (
              <button
                title="Open in Chrome Web Store"
                aria-label={'Store page for ' + e.name}
                disabled={busy}
                onClick={() => storePage(e.id)}
              >
                <ExternalLink size={14} />
              </button>
            )}
            {state ? (
              state === 'off' ? (
                <small aria-label="Installed and off">Off</small>
              ) : (
                <BadgeCheck aria-label="Installed" size={18} />
              )
            ) : (
              e.store && (
                <button className="secondary" disabled={busy} onClick={() => review([e.id])}>
                  {checking === e.id ? 'Checking…' : 'Review…'}
                </button>
              )
            )}
          </div>
        )
      })}
    </details>
  )
}
