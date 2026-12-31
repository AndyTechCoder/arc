import { useState, type ReactNode } from 'react'
import { ChevronRight, ShieldOff, PanelsTopLeft, SlidersHorizontal } from 'lucide-react'
import type { SwitchProfile, SwitchContentRule } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'

type Choices = {
  checked: string[]
  onChange: (selection: string[]) => void
}

type Entry = {
  id: string
  address: string
  profile?: SwitchProfile
  permission?: string
}

const permissionNames: Record<SwitchContentRule['key'], string> = {
  javascript: 'JavaScript',
  images: 'images',
  sound: 'sound',
  popups: 'pop-ups and redirects',
  'background-sync': 'background sync',
}

export function ContentRules({ profiles, ...choices }: Choices & { profiles: SwitchProfile[] }) {
  const entries = profiles.flatMap((profile) =>
    (profile.contentRules ?? []).map(({ id, origin, key }) => ({
      id,
      address: origin,
      profile,
      permission: permissionNames[key],
    })),
  )
  if (!entries.length) return null
  return (
    <ReviewSites
      {...choices}
      entries={entries}
      icon={<SlidersHorizontal size={17} />}
      title="Allowed sites"
      searchLabel="Find a site, permission or Profile"
      description="Choose which exceptions to keep. A selection can override a broader block for that address in the Profile shown. Only allow sites you trust to run scripts, open pop-ups or sync in the background."
    />
  )
}

export function LittleSites({ profiles, ...choices }: Choices & { profiles: SwitchProfile[] }) {
  const owners = new Map<string, SwitchProfile>()
  for (const profile of profiles) for (const host of profile.littleSites ?? []) owners.set(host, profile)
  if (!owners.size) return null
  return (
    <ReviewSites
      {...choices}
      entries={[...owners].map(([address, profile]) => ({ id: address, address, profile }))}
      icon={<PanelsTopLeft size={17} />}
      title="Little Arc Profile choices"
      searchLabel="Find a site or Profile"
      description="When a link opens in Little Arc, use the Profile shown for that site. The www address counts as the same site. Other subdomains stay separate. Existing choices and Air Traffic Control rules take priority."
      selectAll
    />
  )
}

export function SiteChoices({ hosts, ...choices }: Choices & { hosts: string[] }) {
  return (
    <ReviewSites
      {...choices}
      entries={hosts.map((address) => ({ id: address, address }))}
      icon={<ShieldOff size={17} />}
      title="Ad blocker exceptions"
      searchLabel="Find an exception"
      description="Turn off built-in ad and tracker blocking for the sites you select in each new Profile. This covers the exact host on HTTP and HTTPS. Cookie banner blocking stays separate."
    />
  )
}

function ReviewSites({
  entries,
  icon,
  title,
  description,
  searchLabel,
  checked,
  onChange,
  selectAll,
}: Choices & {
  entries: Entry[]
  icon: ReactNode
  title: string
  description: string
  searchLabel: string
  selectAll?: boolean
}) {
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const [open, expand] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = term
    ? entries.filter(
        ({ address, profile, permission }) =>
          address.includes(term) ||
          permission?.toLowerCase().includes(term) ||
          profile?.name.toLowerCase().includes(term) ||
          profile?.directory.toLowerCase().includes(term),
      )
    : entries
  const selected = new Set(checked)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>
          {icon}
          <span>
            {title}
            <small>
              {checked.length} of {entries.length} selected · New Profiles only
            </small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && (
          <>
            <p className="switch-extension-info">{description}</p>
            {entries.length > 8 && (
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
            {selectAll && matches.some(({ id }) => !selected.has(id)) && (
              <div>
                <button
                  className="switch-link"
                  onClick={() => onChange([...new Set([...checked, ...matches.map((item) => item.id)])])}
                >
                  {term ? 'Select matching sites' : 'Select all sites'} ({matches.length})
                </button>
              </div>
            )}
            {matches.slice(0, limit).map(({ id, address, profile, permission }) => (
              <div key={id} className="switch-site">
                <CheckBox
                  label={
                    <span>
                      <bdi dir="ltr">{address}</bdi>
                      {profile && (
                        <small>
                          {permission && <>Allow {permission} · </>}
                          <bdi>{profile.name}</bdi> · <bdi>{profile.directory}</bdi>
                        </small>
                      )}
                    </span>
                  }
                  checked={selected.has(id)}
                  onChange={(on) =>
                    onChange(on ? [...checked, id] : checked.filter((other) => other !== id))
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
