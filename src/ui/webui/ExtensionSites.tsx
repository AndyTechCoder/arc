import { useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, Globe } from 'lucide-react'
import type { ExtensionInfo } from '../../shared/bridge'
import { extensionSiteGroups, type ExtensionSiteGroup } from '../../shared/extensionSites'
import { ExtensionIcon } from './ExtensionCard'

const labels = {
  all: 'All sites on HTTP, HTTPS or both',
  specific: 'Specific sites',
  click: 'When you click the extension',
  other: 'Other site patterns',
}

type Navigate = (view: string) => void
function SiteGroup({ group, go }: { group: ExtensionSiteGroup; go: Navigate }) {
  const [open, show] = useState(false)
  const count = group.requests.length
  return (
    <section className="ex-site-group">
      <button className="ex-detail-link" aria-expanded={open} onClick={() => show(!open)}>
        <Globe size={16} />
        <span>
          <bdi>{group.domain || labels[group.scope]}</bdi>
          {group.domain && group.subdomains && <small> - includes subdomains</small>}
        </span>
        <span>
          {count} {count === 1 ? 'extension' : 'extensions'}
        </span>
        <ChevronDown size={18} />
      </button>
      {open &&
        group.requests.map(({ item, patterns }) => (
          <button key={item.id} className="ex-detail-link ex-site-item" onClick={() => go(item.id)}>
            <ExtensionIcon item={item} size={20} />
            <span>
              <bdi>{item.name}</bdi>
              {patterns.length ? (
                patterns.map((pattern) => (
                  <small key={pattern} dir="ltr">
                    <bdi>{pattern}</bdi>
                  </small>
                ))
              ) : (
                <small>activeTab</small>
              )}
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
    </section>
  )
}

export function ExtensionSites({
  items,
  allSites,
  query,
  go,
}: {
  items: ExtensionInfo[]
  allSites: boolean
  query: string
  go: Navigate
}) {
  const groups = useMemo(() => extensionSiteGroups(items, allSites, query), [items, allSites, query])
  const [limit, setLimit] = useState(100)
  return (
    <section className="ex-card ex-details ex-sites">
      <div className="ex-detail-title">
        <button
          className="ws-round"
          aria-label={allSites ? 'Back to site permissions' : 'Back to extensions'}
          onClick={() => go(allSites ? 'sitePermissions' : 'list')}
        >
          <ArrowLeft size={17} />
        </button>
        <h2>{allSites ? 'All sites' : 'Site permissions'}</h2>
      </div>
      <p className="ex-detail-section">
        Review the access your enabled extensions request. Select an extension to see details or turn it
        off for the whole Profile.
      </p>
      {!allSites && (
        <button className="ex-detail-link" onClick={() => go('allSites')}>
          See extension permissions for other sites
          <ChevronRight size={17} />
        </button>
      )}
      {!groups.length && (
        <p className="ex-detail-section" role="status">
          {query ? 'No search results found' : 'No sites added'}
        </p>
      )}
      {groups.slice(0, limit).map((group) => (
        <SiteGroup key={group.scope + '/' + group.domain} group={group} go={go} />
      ))}
      {groups.length > limit && (
        <button className="ex-detail-link" onClick={() => setLimit(limit + 100)}>
          Show more sites
        </button>
      )}
    </section>
  )
}
