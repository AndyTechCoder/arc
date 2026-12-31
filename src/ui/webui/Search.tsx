import { useState } from 'react'
import { Globe2 } from 'lucide-react'
import { engineRows } from '../../shared/engines'
import { SearchLists } from './SearchLists'
import { searchOrigin, searchProvider } from '../../shared/urls'
import { defaultChoice, offersSuggestions } from '../../shared/search'

import { useUI } from '../store'
import { setProfileEngine } from '../settings/searchEngine'
import { editProfile, Group, Jump, Row, Switch, type SectionProps } from './Rows'

export function SearchSuggestions({
  profile: p,
  googleServices = false,
}: Pick<SectionProps, 'profile'> & { googleServices?: boolean }) {
  const suggested = useUI((s) => p.suggest ?? s.data.settings.suggest)
  const available = offersSuggestions(p)
  return (
    <Switch
      label={googleServices ? 'Improve search suggestions' : 'Include search engine suggestions'}
      detail={
        googleServices && available
          ? 'When you type a search in the Command Bar, Arc Rebuilt sends what you type to your default search engine to get better suggestions. This is off in Incognito.'
          : 'Send what you type to your search engine for suggestions. Available with Google, Bing and DuckDuckGo.'
      }
      value={available && suggested}
      disabled={!available}
      change={(value) =>
        editProfile(p.id, (q) => {
          q.suggest = value
        })
      }
    />
  )
}

export function SearchEngineSection({ profile: p, route, go, siteFilter }: SectionProps) {
  const [change, setChange] = useState(false)
  const [engine, choose] = useState(defaultChoice(p))
  const provider = searchProvider(p)
  const custom = provider?.site !== undefined
  const engines = engineRows(p).map(({ engine, name }) => ({
    id: String(engine),
    label: name,
    template: '',
  }))
  function include(id: string, search: ReturnType<typeof searchProvider>, suffix = '') {
    if (search?.site !== undefined)
      engines.push({
        id,
        label: search.name + ' (' + searchOrigin(search.template) + ')' + suffix,
        template: search.template,
      })
  }
  include(defaultChoice(p), provider)
  if (p.extensionSearch && p.defaultSearchId !== undefined)
    include(
      'site:' + p.defaultSearchId,
      searchProvider({ ...p, extensionSearch: undefined }),
      ' · Previous default',
    )
  const selected = engines.find((item) => item.id === engine)
  const picker = (
    <div className="ws-radios" role="radiogroup" aria-label="Search engines">
      {engines.map(({ id, label }) => (
        <label key={id} className="ws-row">
          <input
            type="radio"
            name={'engine-' + p.id}
            checked={engine === id}
            onChange={() => choose(id)}
          />
          {label}
        </label>
      ))}
      <div className="ws-actions">
        <button className="ws-button" onClick={() => setChange(false)}>
          Cancel
        </button>
        <button
          className="ws-button main"
          disabled={!selected}
          onClick={() => {
            if (selected) setProfileEngine(p, engine, selected.template || undefined)
            setChange(false)
          }}
        >
          Set as default
        </button>
      </div>
    </div>
  )
  const current = (
    <>
      <Row
        label={provider?.name ?? 'Choose a search engine'}
        detail={
          p.extensionSearch && provider
            ? 'Controlled by ' +
              p.extensionSearch.extensionName +
              ' · ' +
              searchOrigin(provider.template)
            : custom
              ? searchOrigin(provider.template)
              : undefined
        }
        icon={Globe2}
      >
        <button
          className="ws-button"
          onClick={() => {
            choose(defaultChoice(p))
            setChange(!change)
          }}
        >
          Change
        </button>
      </Row>
      {change && picker}
    </>
  )
  if (route === 'search')
    return (
      <>
        <Group title="Search engine">
          <div>
            <Row
              label="Search engine"
              detail={'Use this search engine to search the web from the Command Bar in ' + p.name + '.'}
            />
            {current}
          </div>
          <Jump label="Manage search engines and site search" action={() => go('searchEngines')} />
        </Group>
        <Group>
          <SearchSuggestions profile={p} />
        </Group>
      </>
    )
  return (
    <SearchLists
      key={p.id}
      profile={p}
      query={siteFilter ?? ''}
      controlled={p.extensionSearch && current}
    />
  )
}
