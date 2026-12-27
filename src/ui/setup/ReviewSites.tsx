import { useMemo, useState } from 'react'
import { ChevronRight, Globe } from 'lucide-react'
import type { SwitchDestination } from '../../shared/arcSwitch'
import { pinnedOrigins } from '../../shared/switchSites'
import { openTab } from '../../shared/workspace'
import { focusContent } from '../browser/navigation'
import { CheckBox } from '../common/Controls'
import { get, hidePanel, organize, selectInWindow, useUI } from '../store'

export function ReviewSites({ profile, busy }: { profile: SwitchDestination; busy: boolean }) {
  const [expanded, expand] = useState(false)
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [checked, check] = useState<string[]>([])
  const data = useUI((s) => s.data)
  const id = profile.id
  const space =
    data.spaces.find((s) => s.id === profile.spaceId && s.profileId === id) ??
    data.spaces.find((s) => s.profileId === id)
  const sites = useMemo(() => (expanded ? pinnedOrigins(data, id) : undefined), [expanded, data, id])
  const owner = data.profiles.find((item) => item.id === id)
  if (!space || !owner) return null
  const needle = query.trim().toLowerCase()
  const matches = [...(sites ?? [])].filter((site) => site.includes(needle))
  const selected = checked.filter((site) => sites?.has(site))
  const visible = matches.slice(0, limit)
  // Never open a checked address hidden by search or pagination. Keep it
  // on screen with its checkbox so it can still be removed before opening.
  const shown = new Set(visible)
  const retained = selected.filter((site) => !shown.has(site))
  function open(spaceId: string) {
    if (busy || !selected.length || get().options.mode !== 'browser') return
    const origins = pinnedOrigins(get().data, id)
    if (!selected.every((site) => origins.has(site))) return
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
        if (!e.currentTarget.open) {
          check([])
          search('')
          more(40)
        }
      }}
    >
      <summary>
        <Globe size={17} />
        <span>
          Sign in to pinned sites
          <small>Choose homepages from Favorites and Pinned Tabs</small>
        </span>
        <ChevronRight size={14} />
      </summary>
      {expanded && (
        <>
          <p className="switch-extension-info">
            Open new tabs in{' '}
            <strong>
              <bdi>{owner.name}</bdi> → <bdi>{space.name}</bdi>
            </strong>
            . Check each address before signing in.
          </p>
          {(query || matches.length > 8) && (
            <div className="switch-filter">
              <input
                type="search"
                aria-label="Find a pinned site"
                placeholder="Find a pinned site"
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
                label={<bdi dir="ltr">{site}</bdi>}
                disabled={busy}
                checked={checked.includes(site)}
                onChange={(on) =>
                  check((list) => (on ? [...list, site] : list.filter((other) => other !== site)))
                }
              />
            </div>
          ))}
          {!matches.length && (
            <div>{query ? 'No matching sites' : 'No pinned HTTPS sites in this Profile'}</div>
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
                <button className="switch-link" disabled={busy} onClick={() => check([])}>
                  Clear selection
                </button>
              )}
              <button
                className="secondary"
                disabled={busy || !selected.length}
                onClick={() => open(space.id)}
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
