import { useState, type MouseEvent } from 'react'
import { EllipsisVertical, Globe2, Pencil } from 'lucide-react'
import type { SiteSearch } from '../../shared/types'
import { ENGINES, searchOrigin, searchProvider } from '../../shared/urls'
import { defaultChoice, offersSuggestions, removeSearch, setSearchActive } from '../../shared/search'
import { sameSearch, useSearchEditor } from '../settings/useSearchEditor'
import { request, useUI } from '../store'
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

export function SearchEngineSection({ profile: p, route, go }: SectionProps) {
  const [change, setChange] = useState(false)
  const [engine, choose] = useState(defaultChoice(p))
  const { draft, edit, change: changeDraft, cancel, save, stale, error, isNew } = useSearchEditor(p)
  const [remove, confirm] = useState<SiteSearch>()
  const [query, filter] = useState('')
  const provider = searchProvider(p)
  const custom = provider?.site !== undefined
  const engines = Object.keys(ENGINES).map((id) => ({ id, label: id, template: '' }))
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
  const matches = p.searches.filter(
    (site) =>
      site.id === draft?.id ||
      (site.name + ' ' + site.keyword + ' ' + site.template)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const active = matches.filter((site) => !site.inactive)
  const inactive = matches.filter((site) => site.inactive)
  function apply(site: SiteSearch, action: string) {
    if (action === 'default') return setProfileEngine(p, 'site:' + site.id, site.template)
    editProfile(p.id, (profile) => {
      // The native menu or delete confirmation can outlive the row.
      const current = profile.searches.find((s) => s.id === site.id)
      if (!current || !sameSearch(site, current)) return
      if (action === 'delete') removeSearch(profile, site.id)
      else if (action === 'activate' || action === 'deactivate')
        setSearchActive(profile, site.id, action === 'activate')
    })
  }
  async function menu(e: MouseEvent<HTMLButtonElement>, site: SiteSearch) {
    const box = e.currentTarget.getBoundingClientRect()
    const disabled = site.id === p.defaultSearchId
    const action = await request('menu', {
      point: { x: box.left, y: box.bottom + 2 },
      items: [
        ...(!site.inactive
          ? [
              {
                id: 'default',
                label: 'Make default',
                disabled: (disabled && !p.extensionSearch) || !searchOrigin(site.template),
              },
              { id: 'deactivate', label: 'Deactivate', disabled },
            ]
          : []),
        { id: 'delete', label: 'Delete', disabled },
      ],
    })
    if (!action) return
    cancel()
    setChange(false)
    if (action === 'delete') confirm(site)
    else apply(site, action)
  }
  const standalone = draft && !p.searches.some((item) => item.id === draft.id)
  const form = draft && (
    <form
      className="ws-editor"
      onSubmit={(e) => {
        if (save(e)) filter('')
      }}
    >
      <h3>{isNew ? 'Add site search' : 'Edit site search'}</h3>
      {(
        [
          ['name', 'Name'],
          ['keyword', 'Shortcut'],
          ['template', 'URL with %s in place of query'],
        ] as const
      ).map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            autoFocus={key === 'name'}
            required
            spellCheck={false}
            autoComplete="off"
            value={draft[key]}
            onChange={(e) => {
              changeDraft({ [key]: e.target.value })
            }}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        <button type="button" className="ws-button" onClick={cancel}>
          Cancel
        </button>
        <button disabled={!!stale} className="ws-button main">
          {isNew ? 'Add' : 'Save'}
        </button>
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
          (p.siteSearchSpace ? 'Space or Tab.' : 'Tab.') +
          ' Press Return for a shortcut without %s.'
        }
      >
        <button
          className="ws-button"
          onClick={() => {
            confirm(undefined)
            edit()
          }}
        >
          Add
        </button>
      </Row>
      {standalone && form}
      <div className="ws-site-search">
        <input
          aria-label="Search site shortcuts"
          placeholder="Search site shortcuts"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      {!matches.length && <Row label={query ? 'No results found' : 'No sites added'} />}
      {active.map(row)}
      {!!inactive.length && <h3>Inactive shortcuts</h3>}
      {inactive.map(row)}
    </>
  )

  function row(site: SiteSearch) {
    return (
      <div key={site.id}>
        <Row
          label={
            site.name +
            (site.id === p.defaultSearchId
              ? p.extensionSearch
                ? ' (Previous default)'
                : ' (Default)'
              : '')
          }
          detail={
            <>
              <bdi>{site.keyword}</bdi> · <bdi>{searchOrigin(site.template) ?? site.template}</bdi>
            </>
          }
          icon={Globe2}
        >
          {remove?.id === site.id &&
          remove.template === site.template &&
          p.defaultSearchId !== site.id ? (
            <>
              <button className="ws-button" onClick={() => confirm(undefined)}>
                Cancel
              </button>
              <button
                className="ws-button main"
                onClick={() => {
                  apply(remove, 'delete')
                  confirm(undefined)
                }}
              >
                Delete
              </button>
            </>
          ) : (
            <>
              {site.inactive && (
                <button
                  className="ws-button"
                  aria-label={'Activate ' + site.name + ' (' + site.keyword + ')'}
                  onClick={() => apply(site, 'activate')}
                >
                  Activate
                </button>
              )}
              <button
                className="ws-round"
                aria-label={'Edit ' + site.name + ' (' + site.keyword + ')'}
                onClick={() => {
                  confirm(undefined)
                  edit(site)
                }}
              >
                <Pencil size={17} />
              </button>
              <button
                className="ws-round"
                title="More actions"
                aria-haspopup="menu"
                aria-label={'More actions for ' + site.name + ' (' + site.keyword + ')'}
                onClick={(e) => void menu(e, site)}
              >
                <EllipsisVertical size={17} />
              </button>
            </>
          )}
        </Row>
        {draft?.id === site.id && form}
      </div>
    )
  }
}
