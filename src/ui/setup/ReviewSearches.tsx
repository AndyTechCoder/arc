import { useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import type { SwitchProfile } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'

export function ReviewSearches({
  profiles,
  defaults,
  paused,
  onChange,
}: {
  profiles: SwitchProfile[]
  defaults: string[]
  paused: string[]
  onChange: (selection: string[]) => void
}) {
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [open, expand] = useState(false)
  const term = query.trim().toLowerCase()
  const skipped = new Set(paused)
  const rows = profiles.flatMap((profile) => {
    const approved = defaults.includes(profile.id)
    return (profile.searchShortcuts ?? []).map((site) => {
      const isDefault = approved && !!site.defaultCandidate
      return {
        site,
        profile,
        isDefault,
        active: isDefault || (!site.inactive && !skipped.has(site.id)),
      }
    })
  })
  if (!rows.length) return null
  const active = rows.filter((row) => row.active).length
  const matches = term
    ? rows.filter(({ site, profile }) =>
        [site.keyword, site.origin, profile.name, profile.directory].some((text) =>
          text?.toLowerCase().includes(term),
        ),
      )
    : rows
  const toPause = matches.filter((row) => row.active && !row.isDefault)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>
          <Search size={17} />
          <span>
            Site Search shortcuts
            <small>
              {active} active · {rows.length - active} inactive
            </small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && (
          <>
            <p className="switch-extension-info">
              Uncheck a shortcut to copy it as inactive. You can turn it back on in Settings → Profiles.
            </p>
            {rows.length > 8 && (
              <div className="switch-filter">
                <input
                  type="search"
                  aria-label="Filter shortcuts"
                  placeholder="Filter by shortcut, site or Profile"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    more(40)
                  }}
                />
              </div>
            )}
            {toPause.length > 0 && (
              <div>
                <button
                  className="switch-link"
                  onClick={() => onChange([...paused, ...toPause.map(({ site }) => site.id)])}
                >
                  {term ? 'Keep matching shortcuts inactive' : 'Keep all optional shortcuts inactive'} (
                  {toPause.length})
                </button>
              </div>
            )}
            {matches.slice(0, limit).map(({ site, profile, isDefault, active }) => (
              <div key={site.id} className="switch-site">
                <CheckBox
                  disabled={isDefault || site.inactive}
                  checked={active}
                  label={
                    <span>
                      <bdi>{site.keyword ?? 'Shortcut'}</bdi> → <bdi dir="ltr">{site.origin}</bdi>
                      <small>
                        {isDefault
                          ? 'Default search engine'
                          : site.fixed
                            ? 'Open with Return'
                            : 'Search with Tab'}
                        {site.inactive && !isDefault && ' · Inactive in Arc'}
                        {' · '}
                        <bdi>{profile.name}</bdi> · <bdi>{profile.directory}</bdi>
                      </small>
                    </span>
                  }
                  onChange={(on) =>
                    onChange(on ? paused.filter((id) => id !== site.id) : [...paused, site.id])
                  }
                />
              </div>
            ))}
            {!matches.length && <div>No matching shortcuts</div>}
            {matches.length > limit && (
              <div>
                <button className="switch-link" onClick={() => more(limit + 40)}>
                  Show more shortcuts
                </button>
              </div>
            )}
            {paused.length > 0 && (
              <div>
                <button className="switch-link" onClick={() => onChange([])}>
                  Restore Arc’s choices for all shortcuts
                </button>
              </div>
            )}
          </>
        )}
      </details>
    </section>
  )
}
