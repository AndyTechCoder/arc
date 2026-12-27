import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Shield, ShieldOff } from 'lucide-react'
import type { SwitchBlockLists } from '../../shared/arcSwitch'
import { activeBlockLists, restoreBlockLists } from '../../shared/contentBlocking'
import { filterSources } from '../../shared/filterSources'
import { CheckBox } from '../common/Controls'
import { get, patchWorkspace, request, useUI } from '../store'

function labels(ids: string[]) {
  return (
    filterSources
      .filter((s) => ids.includes(s.id))
      .map((s) => s.title)
      .join(', ') || 'All lists off'
  )
}

export function BlockListInvitation({
  lists,
  checked,
  onChange,
}: {
  lists: SwitchBlockLists
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <section className="switch-card switch-list">
      <CheckBox
        checked={checked}
        onChange={onChange}
        label={
          <span>
            <strong>Review ad blocker lists after switching</strong>
            <small>{labels(lists.ids)}</small>
            <small>
              Save Arc’s choices in the report. You can compare lists before downloading anything or
              changing your settings.
            </small>
          </span>
        }
      />
    </section>
  )
}

export function BlockExceptions({
  hosts,
  checked,
  onChange,
}: {
  hosts: string[]
  checked: string[]
  onChange: (hosts: string[]) => void
}) {
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [open, expand] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = hosts.filter((host) => host.includes(term))
  const selected = new Set(checked)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>
          <ShieldOff size={17} />
          <span>
            Ad blocker exceptions
            <small>
              {checked.length} of {hosts.length} selected · New Profiles only
            </small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && (
          <>
            <p className="switch-extension-info">
              Turn off built-in ad and tracker blocking for the sites you select in each new Profile.
              This covers the exact host on HTTP and HTTPS. Cookie banner blocking stays separate.
            </p>
            {hosts.length > 8 && (
              <div className="switch-filter">
                <input
                  type="search"
                  aria-label="Find an exception"
                  placeholder="Find an exception"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    more(40)
                  }}
                />
              </div>
            )}
            {matches.slice(0, limit).map((host) => (
              <div key={host} className="switch-site">
                <CheckBox
                  label={<bdi dir="ltr">{host}</bdi>}
                  checked={selected.has(host)}
                  onChange={(on) =>
                    onChange(on ? [...checked, host] : checked.filter((other) => other !== host))
                  }
                />
              </div>
            ))}
            {!matches.length && <div>No matching sites</div>}
            {matches.length > limit && (
              <div>
                <button className="switch-link" onClick={() => more(limit + 40)}>
                  Show more sites
                </button>
              </div>
            )}
            {checked.length > 0 && (
              <div>
                <button className="switch-link" onClick={() => onChange([])}>
                  Clear selection
                </button>
              </div>
            )}
          </>
        )}
      </details>
    </section>
  )
}

type Props = { ticket: string; lists: SwitchBlockLists; busy: boolean }
function Comparison({ ticket, lists, busy }: Props) {
  const prefs = useUI((s) => s.data.settings)
  const active = activeBlockLists(prefs)
  const key = active.join('/')
  const same = key === lists.ids.join('/')
  const [approval, confirm] = useState<string>()
  const [needed, setNeeded] = useState<string[]>()
  const [working, save] = useState('')
  const [error, fail] = useState('')
  const live = useRef(false)
  useLayoutEffect(() => {
    live.current = true
    let cancelled = false
    request('switchFilters', { ticket })
      .then((missing) => {
        if (!cancelled) setNeeded(missing)
      })
      .catch(() => {
        if (!cancelled) fail('Couldn’t check your filter lists. Reopen this section to try again.')
      })
    return () => {
      live.current = false
      cancelled = true
    }
  }, [ticket])
  const missing = filterSources.filter((s) => needed?.includes(s.id))
  const publishers = [...new Set(missing.map((s) => new URL(s.urls[0]).hostname))]
  const consentKey = key + '|' + needed?.join('/')
  const matches = same && needed?.length === 0
  async function restore() {
    if (!needed || working || busy || approval !== consentKey) return
    fail('')
    confirm(undefined)
    save('Checking lists…')
    try {
      // Only fetch the missing lists the user just saw. A dismissed
      // receipt or another window changing the filters cancels the edit.
      let pending = await request('switchFilters', { ticket })
      for (const source of missing) {
        if (!live.current) return
        if (!pending.includes(source.id)) continue
        save('Downloading ' + source.title + '…')
        pending = await request('switchFilters', { ticket, install: source.id })
        if (live.current) setNeeded(pending)
      }
      if (!live.current) return
      setNeeded(pending)
      if (pending.length || activeBlockLists(get().data.settings).join('/') !== key) {
        fail('The lists changed. Check the selection again.')
        return
      }
      patchWorkspace((data) => {
        restoreBlockLists(data.settings, lists.ids)
        data.settings.filterRevision = Date.now()
      })
    } catch {
      if (live.current)
        fail(
          'Couldn’t prepare every list. Your current selection stays in place. Check your connection and try again.',
        )
    } finally {
      if (live.current) save('')
    }
  }
  return (
    <div className="switch-dns">
      <span>
        <strong>In use now</strong>
        {labels(active)}
      </span>
      <span>
        <strong>From Arc</strong>
        {labels(lists.ids)}
      </span>
      {lists.skipped > 0 && (
        <span>Only supported lists are shown. Some Arc lists have no equivalent.</span>
      )}
      {matches ? (
        <strong role="status">Your active lists match.</strong>
      ) : (
        needed && (
          <>
            <span>
              This replaces the built-in list selection for all Profiles. A Profile using an extension
              for ad blocking keeps that choice.
            </span>
            {!!publishers.length && (
              <span>
                Download missing lists from {publishers.join(', ')}. Each publisher sees your IP address.
                Arc Rebuilt ignores scriptlets and page rewrites.
              </span>
            )}
            <CheckBox
              disabled={busy || !!working}
              checked={approval === consentKey}
              onChange={(on) => confirm(on ? consentKey : undefined)}
              label={
                lists.ids.length
                  ? 'Use these lists for all Profiles'
                  : 'Turn off all built-in lists for all Profiles'
              }
            />
            {working ? (
              <strong role="status">{working}</strong>
            ) : (
              <button className="secondary" disabled={busy || approval !== consentKey} onClick={restore}>
                {publishers.length ? 'Download and apply' : 'Apply lists'}
              </button>
            )}
          </>
        )
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

export function ReviewBlockLists(props: Props) {
  const [open, expand] = useState(false)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>
          <Shield size={17} />
          <span>
            Review ad blocker lists<small>Compare Arc’s choices with your current filters</small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && <Comparison key={props.ticket} {...props} />}
      </details>
    </section>
  )
}
