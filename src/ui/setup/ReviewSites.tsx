import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Globe } from 'lucide-react'
import type { SwitchDestination } from '../../shared/arcSwitch'
import { signInSites } from '../../shared/switchSites'
import { openTab } from '../../shared/workspace'
import { focusContent } from '../browser/navigation'
import { CheckBox } from '../common/Controls'
import { get, hidePanel, organize, request, selectInWindow, useUI } from '../store'
import { reviewNames } from '../../shared/reviewNames'

const changed = 'Bookmarks changed. Include bookmarked sites again to review the current list.'

export function ReviewSites({
  profile,
  busy,
  ticket,
}: {
  profile: SwitchDestination
  busy: boolean
  ticket: string
}) {
  const [expanded, expand] = useState(false)
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [checked, check] = useState<string[]>([])
  const [includeToday, showToday] = useState(false)
  const [destination, chooseSpace] = useState('')
  const data = useUI((s) => s.data)
  const id = profile.id
  const offersBookmarks = (profile.counts.bookmarks ?? 0) > 0
  const [bookmarks, setBookmarks] = useState<{ revision: number; sites: string[] }>()
  const [bookmarkNotice, notify] = useState('')
  const [includeBookmarks, showBookmarks] = useState(false)
  const [verifying, verify] = useState(false)
  const generation = useRef(0)
  const disabled = busy || verifying
  const stopBookmarks = useCallback((message = '') => {
    generation.current++
    showBookmarks(false)
    setBookmarks(undefined)
    verify(false)
    notify(message)
  }, [])
  useLayoutEffect(() => {
    if (!expanded || !includeBookmarks) return
    const seq = ++generation.current
    const off = window.arc.on('bookmarksChanged', ({ profileId }) => {
      if (profileId === id && generation.current === seq) stopBookmarks(changed)
    })
    void request('switchBookmarkSites', { ticket, profileId: id })
      .catch(() => undefined)
      .then((reply) => {
        if (generation.current !== seq) return
        if (reply?.sites) setBookmarks({ revision: reply.revision, sites: reply.sites })
        else stopBookmarks('Couldn’t load bookmarked sites for this Profile.')
      })
    return () => {
      generation.current++
      off()
    }
  }, [ticket, id, expanded, includeBookmarks, stopBookmarks])
  const spaces = data.spaces.filter((s) => s.profileId === id)
  const initial = spaces.find((s) => s.id === profile.spaceId) ?? spaces[0]
  const space = destination ? spaces.find((s) => s.id === destination) : initial
  const sites = useMemo(
    () => (expanded ? signInSites(data, id, includeToday, bookmarks?.sites) : undefined),
    [expanded, data, id, includeToday, bookmarks],
  )
  const needle = query.trim().toLowerCase()
  const matches = useMemo(
    () => [...(sites?.keys() ?? [])].filter((site) => site.includes(needle)),
    [sites, needle],
  )
  // One choice per address, even when it’s both a bookmark and a tab.
  // Forget it when its last source goes away, before it can reappear.
  const selected = useMemo(() => checked.filter((site) => sites?.has(site)), [checked, sites])
  useLayoutEffect(() => {
    if (selected.length !== checked.length) check(selected)
  }, [checked, selected])
  const owner = data.profiles.find((item) => item.id === id)
  if (!initial || !owner) return null
  const checkedSites = new Set(selected)
  const visible = matches.slice(0, limit)
  // Never open a checked address hidden by search or pagination. Keep it
  // on screen with its checkbox so it can still be removed before opening.
  const shown = new Set(visible)
  const retained = selected.filter((site) => !shown.has(site))
  function label(site: string) {
    const kind = sites?.get(site)
    const source = kind === 'today' ? 'Today' : kind === 'bookmark' ? 'Bookmark' : ''
    const first = selected.length > 1 && selected[0] === site
    const hint = [source, first && 'Opens first'].filter(Boolean).join(' · ')
    return (
      <>
        <bdi dir="ltr">{site}</bdi>
        {hint && <small aria-hidden="true">{hint}</small>}
      </>
    )
  }
  async function open(spaceId: string) {
    if (disabled || !selected.length || get().options.mode !== 'browser') return
    // A user may be reviewing another Profile while the same bookmark
    // collection is being edited in a browser window or an extension.
    if (selected.some((site) => sites?.get(site) === 'bookmark')) {
      if (!bookmarks) return
      const seq = generation.current
      const panel = get().panel
      verify(true)
      const reply = await request('switchBookmarkSites', {
        ticket,
        profileId: id,
        revision: bookmarks.revision,
      }).catch(() => undefined)
      if (seq !== generation.current) return
      verify(false)
      if (reply?.revision !== bookmarks.revision) return stopBookmarks(changed)
      if (get().panel !== panel) return
    }
    const origins = signInSites(get().data, id, includeToday, bookmarks?.sites)
    if (!selected.every((site) => origins.has(site) && origins.get(site) === sites?.get(site))) return
    // Keep the entire batch in this Profile, even if another window
    // deletes a Space while the receipt is open. Leave other tabs asleep.
    organize('Open Sites', (s) => {
      if (!s.data.spaces.some((item) => item.id === spaceId && item.profileId === id)) return
      hidePanel(s)
      selected.forEach((site, index) => {
        const tab = openTab(
          s.data,
          site + '/',
          { spaceId, zone: 'today', index },
          new URL(site).host,
          index === 0,
        )
        if (!index) selectInWindow(s, tab.id, spaceId)
      })
    })
    focusContent()
  }
  return (
    <details
      onToggle={(e) => {
        expand(e.currentTarget.open)
        if (e.currentTarget.open) chooseSpace(initial.id)
        else {
          stopBookmarks()
          showToday(false)
          check([])
          search('')
          more(40)
        }
      }}
    >
      <summary>
        <Globe size={17} />
        <span>
          Sign in to websites
          <small>
            {offersBookmarks
              ? 'Choose homepages from tabs or bookmarks'
              : 'Choose homepages from Favorites, Pinned Tabs or Today'}
          </small>
        </span>
        <ChevronRight size={14} />
      </summary>
      {expanded && (
        <>
          <p className="switch-extension-info">
            Open new tabs in{' '}
            <strong>
              <bdi>{owner.name}</bdi>
              {spaces.length === 1 && space && (
                <>
                  {' '}
                  → <bdi>{space.name}</bdi>
                </>
              )}
            </strong>
            . Check each address. Only the first site you choose loads right away.
          </p>
          {(spaces.length > 1 || !space) && (
            <label className="switch-select switch-site-space">
              Open sites in Space
              <select
                aria-label="Open sites in Space"
                disabled={disabled}
                value={space?.id ?? ''}
                onChange={(e) => chooseSpace(e.target.value)}
              >
                {!space && (
                  <option value="" disabled>
                    Choose a Space
                  </option>
                )}
                {reviewNames(spaces).map(({ entry: s, label }) => (
                  <option value={s.id} key={s.id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(includeToday || spaces.some((s) => s.today.length > 0)) && (
            <div className="switch-site-scope">
              <CheckBox
                label="Include Today tabs"
                checked={includeToday}
                disabled={disabled}
                onChange={(on) => {
                  showToday(on)
                  more(40)
                }}
              />
            </div>
          )}
          {offersBookmarks && (
            <div className="switch-site-scope">
              <CheckBox
                label="Include bookmarked sites"
                checked={includeBookmarks}
                disabled={disabled}
                onChange={(on) => {
                  if (!on) stopBookmarks()
                  else {
                    notify('')
                    showBookmarks(true)
                  }
                  more(40)
                }}
              />
            </div>
          )}
          {bookmarkNotice && (
            <p className="switch-extension-info" role="status">
              {bookmarkNotice}
            </p>
          )}
          {includeBookmarks && !bookmarks && (
            <p className="switch-extension-info" role="status">
              Finding bookmarked sites…
            </p>
          )}
          {bookmarks && !bookmarks.sites.some((origin) => sites?.get(origin) === 'bookmark') && (
            <p className="switch-extension-info" role="status">
              No additional HTTPS sites in these bookmarks
            </p>
          )}
          {(query || matches.length > 8) && (
            <div className="switch-filter">
              <input
                type="search"
                aria-label="Find a site"
                placeholder="Find a site"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  more(40)
                }}
              />
            </div>
          )}
          {[...visible, ...retained].map((site) => (
            <div className="switch-site" key={site}>
              <CheckBox
                label={label(site)}
                disabled={disabled}
                checked={checkedSites.has(site)}
                onChange={(on) =>
                  check((list) => (on ? [...list, site] : list.filter((item) => item !== site)))
                }
              />
            </div>
          ))}
          {!matches.length && (query || !includeBookmarks) && (
            <div>
              {query
                ? 'No matching sites'
                : includeToday
                  ? 'No HTTPS sites in these tabs'
                  : 'No pinned HTTPS sites in this Profile'}
            </div>
          )}
          {matches.length > limit && (
            <div>
              <button className="switch-link" onClick={() => more(limit + 40)}>
                Show more sites
              </button>
            </div>
          )}
          {!!sites?.size && (
            <div>
              <span>{selected.length} selected</span>
              {!!selected.length && (
                <button className="switch-link" disabled={disabled} onClick={() => check([])}>
                  Clear selection
                </button>
              )}
              <button
                className="secondary"
                disabled={disabled || !selected.length || !space}
                onClick={() => space && open(space.id)}
              >
                {selected.length === 1 ? 'Open Site' : 'Open Sites'}
              </button>
            </div>
          )}
        </>
      )}
    </details>
  )
}
