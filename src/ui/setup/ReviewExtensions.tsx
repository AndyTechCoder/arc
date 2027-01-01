import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BadgeCheck, ChevronRight, ExternalLink, Puzzle } from 'lucide-react'
import type { SwitchDestination } from '../../shared/arcSwitch'
import type { ExtensionInfo } from '../../shared/bridge'
import { searchOrigin } from '../../shared/urls'
import { panelURL } from '../../shared/extensionPanel'
import { knownBlocker } from '../../shared/contentBlocking'
import { nativeMessagingNotice, siteLimitSummary } from '../../shared/extensionCompatibility'
import { openURL } from '../browser/navigation'
import { CheckBox } from '../common/Controls'
import { dismiss, get, request, useUI } from '../store'

type Installed = Pick<ExtensionInfo, 'name' | 'disabled' | 'searchOverride'> & {
  version?: string
  hasOptions?: boolean
}

type Props = {
  target?: string
  ticket: string
  profile: SwitchDestination
  busy: boolean
  working: (value: boolean) => void
  warn: (value: string) => void
  notice: { text: string; extension: string }
  inform: (value: string, extension?: string) => void
}

export function ReviewExtensions({
  target,
  ticket,
  profile,
  busy,
  working,
  warn,
  notice,
  inform,
}: Props) {
  const { id, extensions } = profile
  const [installed, mark] = useState<Record<string, Installed>>({})
  const controlling = useUI((s) => s.data.profiles.find((p) => p.id === id)?.extensionSearch?.id)
  const changedRow = useRef<HTMLDivElement>(null)
  const receipt = installed[id + '/' + notice.extension]
  const detailed = !!receipt?.version
  const previous = useRef(notice)
  useLayoutEffect(() => {
    const row = changedRow.current
    const fresh = previous.current !== notice
    previous.current = notice
    if (!row || !notice.extension) return
    // The manager can supply the version, options link and search offer
    // after the initial confirmation. That can grow both this row and the
    // help text above it. Keep the whole row visible through that update.
    if (!fresh) {
      const area = row.closest('.switch-body')?.getBoundingClientRect()
      const rect = row.getBoundingClientRect()
      if (!detailed || !area || rect.bottom <= area.top || rect.top >= area.bottom) return
    }
    row.scrollIntoView({ block: 'nearest' })
  }, [notice, detailed])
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
          for (const e of items)
            next[id + '/' + e.id] = {
              name: e.name,
              version: e.version,
              disabled: e.disabled,
              searchOverride: e.searchOverride,
              hasOptions: !e.disabled && !e.unpacked && !!panelURL(e.id, e.options),
            }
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
        mark((list) => ({
          ...list,
          [key(ext)]: { ...list[key(ext)], name: result.name, disabled: result.disabled },
        }))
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
          ext,
        )
      }
    } catch {
      warn('Couldn’t open the extension review. Try again in a regular browser window.')
    } finally {
      working(false)
      check('')
    }
  }

  async function showOptions(ext: string) {
    if (busy) return
    warn('')
    working(true)
    try {
      await request('extensions', { op: 'setupOptions', profileId: id, id: ext })
    } catch {
      warn('Couldn’t open this extension’s options. Check it in Manage Extensions.')
    } finally {
      working(false)
    }
  }

  async function changeSearch(ext: string) {
    if (busy) return
    warn('')
    inform('')
    working(true)
    try {
      await request('extensions', {
        profileId: id,
        id: ext,
        op: controlling === ext ? 'revokeSearch' : 'grantSearch',
      })
    } catch {
      warn('The search engine or extension changed. Review it in Manage Extensions.')
    } finally {
      working(false)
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
        {extensions.some((e) => e.store && installed[key(e.id)]?.hasOptions) &&
          ' Use Options to restore a backup if the extension supports it.'}
      </p>
      {extensions.some((e) => e.safetyWarning) && (
        <p className="switch-extension-info">
          Arc recorded a safety warning for one or more extensions. You can see their names here, but
          Switch won’t reinstall them.
        </p>
      )}
      {extensions.some((e) => e.limitedSites) && (
        <p className="switch-extension-info">
          Extensions with limited site access in Arc stay off. Review their new access in Manage
          Extensions before turning them on.
        </p>
      )}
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
        const offer = !state?.disabled && state?.searchOverride
        const name = state?.name ?? e.name
        const options = e.store && !state?.disabled && state?.hasOptions
        const current = controlling === e.id
        const selectable = multiple && !state && e.store
        const title = (
          <span>
            <strong className="truncate" title={name}>
              {name}
            </strong>
            {name !== e.name && (
              <small className="truncate" title={e.name}>
                In Arc · <bdi>{e.name}</bdi>
              </small>
            )}
            <small>
              {[
                e.pinned && 'Pinned',
                e.openPanel && 'Opens side panel',
                e.notificationsOff && 'Notifications off in Arc',
                e.limitedSites && 'Limited site access in Arc',
                e.limitedSites && siteLimitSummary(e.siteLimits),
                !offer && e.offeredSearch && 'Offered search in Arc',
                e.safetyWarning ? 'Safety warning in Arc' : !e.enabled && 'Was disabled',
                e.nativeMessaging && 'Requests native messaging',
                state ? state.version : e.store || e.safetyWarning ? e.version : 'Install manually',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {offer && (
              <small>
                {current ? 'Default search' : 'Search'} · <bdi>{searchOrigin(offer.template)}</bdi>
              </small>
            )}
            {state && notice.extension === e.id && <small role="status">{notice.text}</small>}
            {!state && failed.has(item) && (
              <small className="switch-retry">Couldn’t install. Choose Review to retry.</small>
            )}
          </span>
        )
        return (
          <div
            key={item}
            className="switch-extension-row"
            data-extension-target={target === e.id || undefined}
            tabIndex={target === e.id ? -1 : undefined}
            ref={notice.extension === e.id ? changedRow : undefined}
          >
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
            {offer && (
              <button
                className="switch-link"
                aria-label={
                  current ? 'Stop using ' + name + ' for search' : 'Use ' + name + ' for search'
                }
                disabled={busy}
                onClick={() => changeSearch(e.id)}
              >
                {current ? 'Restore previous' : 'Use for search…'}
              </button>
            )}
            {options && (
              <button
                className="switch-link"
                aria-label={'Options for ' + name}
                title={'Options for ' + name}
                disabled={busy}
                onClick={() => showOptions(e.id)}
              >
                Options…
              </button>
            )}
            {e.store && (
              <button
                title="Open in Chrome Web Store"
                aria-label={'Store page for ' + name}
                disabled={busy}
                onClick={() => storePage(e.id)}
              >
                <ExternalLink size={14} />
              </button>
            )}
            {state ? (
              state.disabled ? (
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
