import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { settingsPages } from '../../shared/browserSettings'
import { resetSiteGrants } from '../../shared/browsingData'
import { editSiteSettings } from '../../shared/siteExceptions'
import { activeSiteBlocks, setPatternBlock } from '../../shared/sitePatterns'
import {
  permissionOrigins,
  siteGroups,
  type SiteEntry,
  type SiteGroup,
  type SiteInventory,
  type SiteOrder,
} from '../../shared/siteInventory'
import type { Profile } from '../../shared/types'
import { siteBlockDeadline } from '../settings/Permissions'
import { sizeText } from '../sidebar/Shelf'
import { get, request, toast, useUI } from '../store'
import { editProfile, Jump, Row } from './Rows'
import { SettingsDialog } from './SettingsDialog'
import { SiteIcon } from './SettingsIcons'
import { categories } from './SiteCategories'
import { SiteListIcon } from './SiteListControls'

export type AllSitesReturn = {
  origin: string
  filter: string
  order: SiteOrder
  expanded: string[]
  scroll: number
}
type Selection =
  | { kind: 'all' }
  | { kind: 'filtered'; entries: SiteEntry[] }
  | { kind: 'site'; entries: SiteEntry[]; label: string }

function scope(site: SiteEntry) {
  return site.origin?.replace(/^https:\/\//, '') ?? site.domain
}
function usage(bytes: number | undefined, cookies: number) {
  const size = bytes === undefined ? undefined : sizeText(bytes)
  const count = cookies ? cookies + (cookies === 1 ? ' cookie' : ' cookies') : undefined
  return [size, count].filter(Boolean).join(' · ') || 'Saved settings'
}

function SiteRow({
  profile,
  group,
  entry,
  expanded,
  toggle,
  open,
  remove,
}: {
  profile: Profile
  group: SiteGroup
  entry?: SiteEntry
  expanded: boolean
  toggle: () => void
  open: (origin: string) => void
  remove: (value: Selection) => void
}) {
  const nested = !!entry
  const site = entry ?? (group.entries.length === 1 ? group.entries[0] : undefined)
  const label = site ? scope(site) : group.name
  const title = site?.origin ?? label
  const isParent = !site
  const cookieOnly = site && !site.origin
  const description = usage(site ? site.bytes : group.bytes, site?.cookies ?? group.cookies)
  return (
    <div className="ws-stored-row" data-nested={nested || undefined}>
      <button
        className="ws-stored-site"
        aria-label={title}
        title={title}
        data-origin={site?.origin}
        aria-expanded={isParent ? expanded : undefined}
        disabled={cookieOnly}
        onClick={() => {
          if (!site) toggle()
          else if (site.origin) open(site.origin)
        }}
      >
        <SiteListIcon
          profileId={profile.id}
          site={site?.origin && profile.sites[site.origin] ? site.origin : undefined}
        />
        <span className="ws-stored-text">
          <bdi dir="ltr" className="truncate">
            {label}
          </bdi>
          <span className="ws-stored-info truncate">{description}</span>
        </span>
        {isParent ? (
          <SiteIcon name="cr:keyboard-arrow-down" />
        ) : (
          !cookieOnly && <SiteIcon name="cr:arrow-right" />
        )}
      </button>
      <button
        className="ws-round ws-remove-site"
        aria-label={'Delete data for ' + title}
        title={'Delete data for ' + label}
        onClick={() => remove({ kind: 'site', label, entries: site ? [site] : group.entries })}
      >
        <SiteIcon name="images:delete-gray" />
      </button>
    </div>
  )
}

function ConfirmRemoval({
  selection,
  profile,
  close,
  refresh,
}: {
  selection: Selection
  profile: Profile
  close: () => void
  refresh: () => void
}) {
  const [busy, working] = useState(false)
  const [error, warn] = useState(false)
  const all = selection.kind === 'all'
  const reset = selection.kind === 'site' && selection.entries.some((e) => !!e.origin)
  async function confirm() {
    if (busy) return
    working(true)
    warn(false)
    const profileId = profile.id
    try {
      if (all) await request('clear', { profileId, kinds: ['cookies'] })
      else {
        // The list is frozen when the dialog opens. Never widen a deletion
        // to an entire Profile if a row has no known origin. Cookie scopes
        // have no scheme or port and must never reset a site's permissions.
        for (const entry of selection.entries) {
          const origin = entry.origin ?? 'https://' + entry.domain
          await request('clear', {
            profileId,
            origin,
            kinds: [!entry.origin ? 'cookiesOnly' : entry.cookies ? 'cookies' : 'siteStorage'],
          })
        }
        if (reset)
          editProfile(profileId, (p) => {
            for (const entry of selection.entries)
              if (entry.origin && p.sites[entry.origin])
                editSiteSettings(p, entry.origin, resetSiteGrants)
          })
      }
      close()
      toast('Site data cleared')
    } catch {
      warn(true)
    } finally {
      refresh()
      working(false)
    }
  }
  const title = all
    ? 'Delete all data'
    : selection.kind === 'filtered'
      ? 'Delete displayed data'
      : reset
        ? 'Delete site data and permissions'
        : 'Delete cookies'
  return (
    <SettingsDialog
      title={title}
      className="ws-exception-dialog ws-site-decision ws-remove-sites"
      close={() => {
        if (!busy) close()
      }}
    >
      <h2>
        {title}
        {selection.kind === 'site' && (
          <>
            {' '}
            for <bdi dir="ltr">{selection.label}</bdi>
          </>
        )}
        ?
      </h2>
      {all ? (
        <p>
          This clears data in <bdi>{profile.name}</bdi>, including sites missing from this list.
        </p>
      ) : selection.kind === 'filtered' ? (
        <p>
          This clears cookies and site data for {selection.entries.length} matching{' '}
          {selection.entries.length === 1 ? 'entry' : 'entries'} in <bdi>{profile.name}</bdi>.
        </p>
      ) : selection.entries.length > 1 ? (
        <p>
          This includes {selection.entries.length} entries in <bdi>{profile.name}</bdi>.
        </p>
      ) : null}
      <ul>
        <li>
          <SiteIcon name="all-sites:logout-custom" />
          {all
            ? 'You may be signed out of all sites, including in open tabs'
            : selection.entries.some((e) => !!e.cookies)
              ? 'You may be signed out of this site and related sites'
              : 'You may be signed out. Shared cookies will be kept.'}
        </li>
        {(all || selection.entries.some((e) => e.origin)) && (
          <li>
            <SiteIcon name="all-sites:offline-custom" />
            Offline data, local drafts and device access will be removed
          </li>
        )}
      </ul>
      {error && <p role="alert">Some data couldn’t be deleted. Check the list before trying again.</p>}
      <div className="ws-actions">
        <button className="ws-button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="ws-button main" disabled={busy || error} onClick={() => void confirm()}>
          Delete
        </button>
      </div>
    </SettingsDialog>
  )
}

export function AllSites({
  profile,
  filter,
  visible,
  previous,
  details,
}: {
  profile: Profile
  filter: string
  visible: boolean
  previous?: AllSitesReturn
  details: (value: AllSitesReturn) => void
}) {
  const [inventory, show] = useState<SiteInventory>()
  const [error, failed] = useState(false)
  const [order, sort] = useState<SiteOrder>(previous?.order ?? 'visits')
  const [expanded, expand] = useState<string[]>(previous?.expanded ?? [])
  const [pattern, select] = useState('')
  const [confirm, ask] = useState<Selection>()
  const [revision, refresh] = useState(0)
  const focused = useUI((s) => s.focused)
  const root = useRef<HTMLDivElement>(null)
  const restore = useRef(previous)
  const query = filter.trim().toLowerCase()
  useEffect(() => {
    if (!focused || !visible) return
    let cancelled = false
    failed(false)
    void request('siteInventory', profile.id).then(
      (result) => {
        if (!cancelled) show(result)
      },
      () => {
        if (!cancelled) {
          failed(true)
          show(undefined)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [profile.id, focused, visible, revision])
  const groups = useMemo(
    () => (inventory ? siteGroups(inventory, permissionOrigins(profile), order, query) : []),
    [inventory, profile.sites, order, query],
  )
  const blocks = activeSiteBlocks(profile)
  const patterns = Object.keys(blocks)
    .filter((key) => key.toLowerCase().includes(query))
    .sort()
  const total = groups.reduce((sum, g) => sum + g.bytes, 0)
  useLayoutEffect(() => {
    const value = restore.current
    const main = root.current?.closest('main')
    if (!value || !inventory || !main) return
    restore.current = undefined
    if (value.filter !== filter || !get().focused) return
    main.scrollTop = value.scroll
    const row = Array.from(main.querySelectorAll<HTMLButtonElement>('.ws-stored-site')).find(
      (el) => el.dataset.origin === value.origin,
    )
    if (row && document.activeElement?.classList.contains('ws-up')) {
      row.focus({ preventScroll: true })
      const bounds = main.getBoundingClientRect()
      const target = row.getBoundingClientRect()
      if (target.top < bounds.top || target.bottom > bounds.bottom)
        row.scrollIntoView({ block: 'nearest' })
    }
  }, [inventory, filter])
  function open(origin: string) {
    details({ origin, filter, order, expanded, scroll: root.current?.closest('main')?.scrollTop ?? 0 })
  }
  return (
    <div className="ws-all-sites" ref={root}>
      <label className="ws-site-sort">
        Sort by
        <select aria-label="Sort by" value={order} onChange={(e) => sort(e.target.value as SiteOrder)}>
          <option value="visits">Most visited</option>
          <option value="storage">Data stored</option>
          <option value="name">Name</option>
        </select>
      </label>
      <div className="ws-stored-total">
        <span
          role="status"
          title="Measured quota storage for recent sites and saved settings. Local storage, cached pages and other data may be missing."
        >
          {error
            ? 'Site data unavailable'
            : !inventory
              ? 'Checking…'
              : (query ? 'Measured storage for displayed sites' : 'Measured storage used by sites') +
                ' · ' +
                sizeText(total)}
        </span>
        {error ? (
          <button className="ws-button" onClick={() => refresh((n) => n + 1)}>
            Try again
          </button>
        ) : (
          groups.length > 0 && (
            <button
              className="ws-button"
              onClick={() =>
                ask(
                  query
                    ? { kind: 'filtered', entries: groups.flatMap((g) => g.entries) }
                    : { kind: 'all' },
                )
              }
            >
              {query ? 'Delete displayed data' : 'Delete all data'}
            </button>
          )
        )}
      </div>
      {inventory && !groups.length && !patterns.length && (
        <div className="ws-stored-empty">
          {query ? 'No results found' : 'Sites you visit will appear here'}
        </div>
      )}
      {groups.map((group) => {
        const isOpen = expanded.includes(group.name)
        const props = {
          profile,
          group,
          expanded: isOpen,
          open,
          remove: ask,
          toggle: () =>
            expand((items) => (isOpen ? items.filter((s) => s !== group.name) : [...items, group.name])),
        }
        return (
          <section key={group.name} className="ws-stored-group">
            <SiteRow {...props} />
            {isOpen &&
              group.entries.length > 1 &&
              group.entries.map((entry) => (
                <SiteRow key={entry.origin ?? entry.domain} entry={entry} {...props} />
              ))}
          </section>
        )
      })}
      {!!patterns.length && <h3>Site rules</h3>}
      {patterns.map((key) => {
        const blocked = categories.filter((item) => blocks[key].includes(item.key))
        return (
          <section key={key} className="ws-site-list">
            <Jump
              label={key}
              icon={SlidersHorizontal}
              detail={'Blocked · ' + blocked.map((item) => settingsPages[item.route]).join(', ')}
              action={() => select(pattern === key ? '' : key)}
            />
            {pattern === key && (
              <div className="ws-expanded">
                {blocked.map((item) => (
                  <Row
                    key={item.key}
                    label={settingsPages[item.route]}
                    icon={item.icon}
                    detail={siteBlockDeadline(profile, key, item.key)}
                  >
                    <button
                      className="ws-button"
                      aria-label={'Remove block for ' + settingsPages[item.route]}
                      onClick={() =>
                        editProfile(profile.id, (p) => setPatternBlock(p, key, item.key, false))
                      }
                    >
                      Remove
                    </button>
                  </Row>
                ))}
              </div>
            )}
          </section>
        )
      })}
      {inventory?.partial && <p className="ws-explanation">Some site storage couldn’t be measured.</p>}
      {confirm && (
        <ConfirmRemoval
          selection={confirm}
          profile={profile}
          close={() => ask(undefined)}
          refresh={() => refresh((n) => n + 1)}
        />
      )}
    </div>
  )
}
