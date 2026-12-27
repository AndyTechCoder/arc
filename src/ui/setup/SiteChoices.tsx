import { useState } from 'react'
import { ChevronRight, ShieldOff, PanelsTopLeft } from 'lucide-react'
import type { SwitchProfile } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'

type Choices = {
  checked: string[]
  onChange: (hosts: string[]) => void
}

export function LittleSites({ profiles, ...choices }: Choices & { profiles: SwitchProfile[] }) {
  const owners = new Map<string, SwitchProfile>()
  for (const profile of profiles) for (const host of profile.littleSites ?? []) owners.set(host, profile)
  if (!owners.size) return null
  return <SiteChoices hosts={[...owners.keys()]} owners={owners} {...choices} />
}

export function SiteChoices({
  hosts,
  checked,
  onChange,
  owners,
}: Choices & {
  hosts: string[]
  owners?: Map<string, SwitchProfile>
}) {
  const searchLabel = owners ? 'Find a site or Profile' : 'Find an exception'
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [open, expand] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = hosts.filter((host) => {
    const owner = owners?.get(host)
    return (
      host.includes(term) ||
      owner?.name.toLowerCase().includes(term) ||
      owner?.directory.toLowerCase().includes(term)
    )
  })
  const selected = new Set(checked)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>
          {owners ? <PanelsTopLeft size={17} /> : <ShieldOff size={17} />}
          <span>
            {owners ? 'Little Arc Profile choices' : 'Ad blocker exceptions'}
            <small>
              {checked.length} of {hosts.length} selected · New Profiles only
            </small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && (
          <>
            <p className="switch-extension-info">
              {owners
                ? 'When a link opens in Little Arc, use the Profile shown for that site. The www address counts as the same site. Other subdomains stay separate. Existing choices and Air Traffic Control rules take priority.'
                : 'Turn off built-in ad and tracker blocking for the sites you select in each new Profile. This covers the exact host on HTTP and HTTPS. Cookie banner blocking stays separate.'}
            </p>
            {hosts.length > 8 && (
              <div className="switch-filter">
                <input
                  type="search"
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    more(40)
                  }}
                />
              </div>
            )}
            {owners && matches.some((host) => !selected.has(host)) && (
              <div>
                <button
                  className="switch-link"
                  onClick={() => onChange([...new Set([...checked, ...matches])])}
                >
                  {term ? 'Select matching sites' : 'Select all sites'} ({matches.length})
                </button>
              </div>
            )}
            {matches.slice(0, limit).map((host) => {
              const owner = owners?.get(host)
              return (
                <div key={host} className="switch-site">
                  <CheckBox
                    label={
                      <span>
                        <bdi dir="ltr">{host}</bdi>
                        {owner && (
                          <small>
                            <bdi>{owner.name}</bdi> · <bdi>{owner.directory}</bdi>
                          </small>
                        )}
                      </span>
                    }
                    checked={selected.has(host)}
                    onChange={(on) =>
                      onChange(on ? [...checked, host] : checked.filter((other) => other !== host))
                    }
                  />
                </div>
              )
            })}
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
