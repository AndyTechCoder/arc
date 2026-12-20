import { useState } from 'react'
import { Globe2, Pencil, Trash2 } from 'lucide-react'
import type { SearchEngine, SiteSearch } from '../../shared/types'
import { ENGINES } from '../../shared/urls'
import { upsertSearch, validateSearch } from '../../shared/search'
import { uid } from '../../shared/workspace'
import { useUI } from '../store'
import { editProfile, Group, Jump, Row, Switch, type SectionProps } from './Rows'

export function SearchEngineSection({ profile: p, route, go }: SectionProps) {
  const [change, setChange] = useState(false)
  const [engine, choose] = useState(p.engine)
  const [draft, edit] = useState<SiteSearch>()
  const [remove, confirm] = useState<string>()
  const [query, filter] = useState('')
  const [error, fail] = useState('')
  const suggested = useUI((s) => p.suggest ?? s.data.settings.suggest)
  const engines = Object.keys(ENGINES) as SearchEngine[]
  const picker = (
    <div className="ws-radios" role="radiogroup" aria-label="Search engines">
      {engines.map((item) => (
        <label key={item} className="ws-row">
          <input
            type="radio"
            name={'engine-' + p.id}
            checked={engine === item}
            onChange={() => choose(item)}
          />
          {item}
        </label>
      ))}
      <div className="ws-actions">
        <button className="ws-button" onClick={() => setChange(false)}>
          Cancel
        </button>
        <button
          className="ws-button main"
          onClick={() => {
            editProfile(p.id, (q) => {
              q.engine = engine
            })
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
      <Row label={p.engine} icon={Globe2}>
        <button
          className="ws-button"
          onClick={() => {
            choose(p.engine)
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
          <Switch
            label="Include search engine suggestions"
            detail="Send what you type to your search engine for suggestions. Available with Google, Bing and DuckDuckGo."
            value={suggested}
            change={(value) =>
              editProfile(p.id, (q) => {
                q.suggest = value
              })
            }
          />
        </Group>
      </>
    )
  const matches = p.searches.filter((site) =>
    (site.name + ' ' + site.keyword + ' ' + site.template)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const isNew = draft && !p.searches.some((item) => item.id === draft.id)
  const form = draft && (
    <form
      className="ws-editor"
      onSubmit={(e) => {
        e.preventDefault()
        const result = validateSearch(p, draft)
        if (typeof result === 'string') return fail(result)
        editProfile(p.id, (q) => upsertSearch(q, result))
        edit(undefined)
        filter('')
      }}
    >
      <h3>{isNew ? 'Add site search' : 'Edit site search'}</h3>
      {(
        [
          ['name', 'Name', 42],
          ['keyword', 'Shortcut', 32],
          ['template', 'URL with %s in place of query', 2000],
        ] as const
      ).map(([key, label, maxLength]) => (
        <label key={key}>
          {label}
          <input
            autoFocus={key === 'name'}
            required
            spellCheck={false}
            autoComplete="off"
            maxLength={maxLength}
            value={draft[key]}
            onChange={(e) => {
              edit({ ...draft, [key]: e.target.value })
              fail('')
            }}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        <button type="button" className="ws-button" onClick={() => edit(undefined)}>
          Cancel
        </button>
        <button className="ws-button main">{isNew ? 'Add' : 'Save'}</button>
      </div>
    </form>
  )
  return (
    <>
      <Row label="You can use shortcuts in the address bar to quickly search a specific site or to use a different search engine" />
      <Row
        label="Keyboard shortcut"
        detail="In the address bar, use this keyboard shortcut with shortcuts for search engines and site search"
      />
      <div className="ws-shortcut-keys" role="radiogroup" aria-label="Keyboard shortcut">
        {[true, false].map((space) => (
          <label className="ws-row" key={String(space)}>
            <input
              type="radio"
              name={'search-trigger-' + p.id}
              checked={!!p.siteSearchSpace === space}
              onChange={() =>
                editProfile(p.id, (profile) => {
                  profile.siteSearchSpace = space
                })
              }
            />
            {space ? 'Space or Tab' : 'Tab'}
          </label>
        ))}
      </div>
      <h3>Search engines</h3>
      {current}
      <h3>Site search</h3>
      <Row
        label={
          'To search a specific site, type its shortcut in the Command Bar, then press ' +
          (p.siteSearchSpace ? 'Space or Tab.' : 'Tab.')
        }
      >
        <button
          className="ws-button"
          onClick={() => {
            confirm(undefined)
            fail('')
            edit({ id: uid(), name: '', keyword: '', template: '' })
          }}
        >
          Add
        </button>
      </Row>
      {isNew && form}
      <div className="ws-site-search">
        <input
          aria-label="Search site shortcuts"
          placeholder="Search site shortcuts"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      {!matches.length && <Row label={query ? 'No results found' : 'No sites added'} />}
      {matches.map((site) => (
        <div key={site.id}>
          <Row label={site.name} detail={site.keyword} icon={Globe2}>
            {remove === site.id ? (
              <>
                <button className="ws-button" onClick={() => confirm(undefined)}>
                  Cancel
                </button>
                <button
                  className="ws-button main"
                  onClick={() => {
                    editProfile(p.id, (q) => {
                      q.searches = q.searches.filter((item) => item.id !== site.id)
                    })
                    confirm(undefined)
                  }}
                >
                  Delete
                </button>
              </>
            ) : (
              <>
                <button
                  className="ws-round"
                  aria-label={'Edit ' + site.name + ' (' + site.keyword + ')'}
                  onClick={() => {
                    confirm(undefined)
                    fail('')
                    edit(site)
                  }}
                >
                  <Pencil size={17} />
                </button>
                <button
                  className="ws-round"
                  aria-label={'Delete ' + site.name + ' (' + site.keyword + ')'}
                  onClick={() => {
                    edit(undefined)
                    confirm(site.id)
                  }}
                >
                  <Trash2 size={17} />
                </button>
              </>
            )}
          </Row>
          {draft?.id === site.id && form}
        </div>
      ))}
    </>
  )
}
