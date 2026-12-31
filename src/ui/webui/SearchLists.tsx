import { useRef, useCallback, useId, useState, type ReactNode } from 'react'
import { engineRows, removeEngine, type EngineRow } from '../../shared/engines'
import { removeSearch, setSearchActive } from '../../shared/search'
import { searchOrigin } from '../../shared/urls'
import type { Profile, SiteSearch } from '../../shared/types'
import { setProfileEngine } from '../settings/searchEngine'
import { sameSearch, useSearchEditor } from '../settings/useSearchEditor'
import { useSearchOffers } from '../settings/useSearchOffers'
import { SiteActionsMenu, SiteListIcon } from './SiteListControls'
import { SiteIcon } from './SettingsIcons'
import { editProfile } from './Rows'
import { SettingsDialog } from './SettingsDialog'

function Editor({ editor }: { editor: ReturnType<typeof useSearchEditor> }) {
  const { draft, change, cancel, save, isNew, error, stale, builtin } = editor
  const prefix = useId()
  if (!draft) return null
  const title = builtin ? 'Edit search engine' : isNew ? 'Add site search' : 'Edit site search'
  const fields = [
    ['name', 'Name'],
    ['keyword', 'Shortcut'],
    ['template', 'URL with %s in place of query'],
  ] as const
  return (
    <SettingsDialog title={title} className="ws-exception-dialog ws-search-dialog" close={cancel}>
      <form className="ws-editor ws-engine-form" onSubmit={save}>
        <h2>{title}</h2>
        {fields.map(([key, label]) => (
          <div className="ws-site-value" key={key}>
            <label htmlFor={prefix + key}>{label}</label>
            <input
              id={prefix + key}
              required
              spellCheck={false}
              autoComplete="off"
              disabled={builtin && key === 'template'}
              value={draft[key]}
              onChange={(e) => change({ [key]: e.target.value })}
            />
          </div>
        ))}
        {!!error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <button type="button" className="ws-button" onClick={cancel}>
            Cancel
          </button>
          <button
            className="ws-button main"
            disabled={!!stale || fields.some(([key]) => !draft[key].trim())}
          >
            {isNew ? 'Add' : 'Save'}
          </button>
        </div>
      </form>
    </SettingsDialog>
  )
}

type Item = SiteSearch | EngineRow
function stock(item: Item): item is EngineRow {
  return 'engine' in item
}

function SearchActions({
  item,
  selected,
  controlled,
  apply,
}: {
  item: Item
  selected: boolean
  controlled: boolean
  apply: (item: Item, action: string) => void
}) {
  // Keep a snapshot only for the open menu. A second window can edit the
  // shortcut while it is open, including its recipient or default status.
  const [opened, show] = useState<{ item: Item; selected: boolean; controlled: boolean }>()
  const anchor = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => show(undefined), [])
  const open =
    !!opened &&
    opened.controlled === controlled &&
    opened.selected === selected &&
    sameSearch(item, opened.item)
  if (opened && !open) dismiss()
  const label = item.name + ' (' + item.keyword + ')'
  const disabled = selected && !controlled
  function select(action: string) {
    dismiss()
    anchor.current?.focus({ preventScroll: true })
    apply(item, action)
  }
  return (
    <>
      <button
        className="ws-round"
        title="More actions"
        ref={anchor}
        aria-haspopup="menu"
        aria-label={'More actions for ' + label}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => show(open ? undefined : { item, selected, controlled })}
      >
        <SiteIcon name="cr:more-vert" />
      </button>
      {open && anchor.current && !disabled && (
        <SiteActionsMenu anchor={anchor.current} site={label} dismiss={dismiss} offset={22}>
          <button
            role="menuitem"
            disabled={!searchOrigin(item.template)}
            onClick={() => select('default')}
          >
            Make default
          </button>
          {!stock(item) && !item.inactive && (
            <button role="menuitem" disabled={selected} onClick={() => select('deactivate')}>
              Deactivate
            </button>
          )}
          <button role="menuitem" disabled={selected} onClick={() => select('delete')}>
            Delete
          </button>
        </SiteActionsMenu>
      )}
    </>
  )
}

export function SearchLists({
  profile: p,
  query,
  controlled,
}: {
  profile: Profile
  query: string
  controlled?: ReactNode
}) {
  const editor = useSearchEditor(p)
  const [remove, confirm] = useState<Item>()
  const [expanded, expand] = useState(false)
  const { offers, review } = useSearchOffers(p)
  const term = query.trim().toLowerCase()
  function matches(site: Item) {
    return !term || (site.name + ' ' + site.keyword + ' ' + site.template).toLowerCase().includes(term)
  }
  function selected(site: Item) {
    return stock(site) ? !p.defaultSearchId && site.engine === p.engine : site.id === p.defaultSearchId
  }
  const sites = [...p.searches, ...offers].filter(matches)
  const providers: Item[] = [...engineRows(p).filter(matches), ...sites.filter(selected)]
  providers.sort((a, b) => Number(selected(b)) - Number(selected(a)))
  const active = sites.filter((s) => !selected(s) && !s.inactive).sort(byName)
  const inactive = sites.filter((s) => s.inactive).sort(byName)
  function byName(a: SiteSearch, b: SiteSearch) {
    return a.name.localeCompare(b.name)
  }

  function apply(site: Item, action: string) {
    if (stock(site)) {
      if (action === 'default') setProfileEngine(p, site.engine)
      if (action === 'delete')
        editProfile(p.id, (profile) => {
          removeEngine(profile, site)
        })
      return
    }
    const choose = () => setProfileEngine(p, 'site:' + site.id, site.template)
    if (offers.some((o) => o.id === site.id)) {
      if (action === 'delete') void review(site, 'dismiss')
      if (action === 'activate' || action === 'default')
        void review(site, 'activate').then((saved) => {
          if (saved && action === 'default') choose()
        })
      return
    }
    if (action === 'default' && !site.inactive) return choose()
    editProfile(p.id, (profile) => {
      const current = profile.searches.find((s) => s.id === site.id)
      if (!current || !sameSearch(site, current)) return
      if (action === 'delete') removeSearch(profile, site.id)
      else if (action === 'activate' || action === 'deactivate' || action === 'default')
        setSearchActive(profile, site.id, action !== 'deactivate')
    })
    if (action === 'default') choose()
  }
  function action(site: Item, operation: string) {
    if (operation === 'delete') confirm(site)
    else apply(site, operation)
  }

  function table(title: string, rows: Item[], suggested = false) {
    if (!rows.length)
      return (
        <p className="ws-search-empty">
          {term
            ? 'No results found'
            : suggested
              ? 'Other saved search engines will appear here'
              : 'No sites added'}
        </p>
      )
    return (
      <div className="ws-engine-list" role="table" aria-label={title} data-inactive={suggested}>
        <div role="row">
          <span role="columnheader">Name</span>
          <span role="columnheader">{suggested ? 'Query URL' : 'Shortcut'}</span>
          <span role="columnheader" aria-label="Actions" />
        </div>
        {rows.map((site) => {
          const choice = selected(site)
          const label =
            site.name + (choice ? (p.extensionSearch ? ' (Previous default)' : ' (Default)') : '')
          const id = site.name + ' (' + site.keyword + ')'
          return (
            <div role="row" data-default={choice && !p.extensionSearch} key={site.id}>
              <span role="cell">
                <SiteListIcon
                  profileId={p.id}
                  site={searchOrigin(site.template)}
                  template={site.template}
                />
                <bdi title={label}>{label}</bdi>
              </span>
              <span role="cell">
                <bdi dir="ltr" title={site.template}>
                  {suggested ? site.template : site.keyword}
                </bdi>
              </span>
              <span role="cell">
                {site.inactive ? (
                  <button
                    className="ws-button"
                    aria-label={'Activate ' + id}
                    onClick={() => apply(site, 'activate')}
                  >
                    Activate
                  </button>
                ) : (
                  <button
                    className="ws-round"
                    title="Edit"
                    aria-label={'Edit ' + id}
                    onClick={() => (stock(site) ? editor.editBuiltin(site) : editor.edit(site))}
                  >
                    <SiteIcon name="images:edit" />
                  </button>
                )}
                <SearchActions
                  item={site}
                  selected={choice}
                  controlled={!!p.extensionSearch}
                  apply={action}
                />
              </span>
            </div>
          )
        })}
      </div>
    )
  }
  const close = () => confirm(undefined)
  return (
    <>
      <div className="ws-search-intro">
        You can use shortcuts in the address bar to quickly search a specific site or to use a different
        search engine
      </div>
      <div className="ws-search-key">
        Keyboard shortcut
        <div>
          In the address bar, use this keyboard shortcut with shortcuts for search engines and site
          search
        </div>
      </div>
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
      {controlled}
      <div className="ws-engine-heading">
        <div>
          <h3>Search engines</h3>
          To use a search engine other than the default, type its shortcut in the address bar, followed
          by your preferred keyboard shortcut. You can also change your default search engine here.
        </div>
      </div>
      {table('Search engines', providers)}
      <div className="ws-engine-heading">
        <div>
          <h3>Site search</h3>
          To search a specific site, type its shortcut in the address bar, followed by your preferred
          keyboard shortcut.
        </div>
        <button className="ws-button" onClick={() => editor.edit()}>
          Add
        </button>
      </div>
      {table('Site search', active)}
      <div className="ws-engine-heading">
        <h3>Inactive shortcuts</h3>
      </div>
      {table('Inactive shortcuts', inactive.slice(0, expanded || term ? undefined : 5), true)}
      {inactive.length > 5 && !term && (
        <button
          className="ws-inactive-more ws-row"
          aria-label="Additional inactive sites"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <SiteIcon name="cr:keyboard-arrow-down" />
        </button>
      )}
      <Editor editor={editor} />
      {remove && (
        <SettingsDialog
          title="Delete search engine"
          className="ws-exception-dialog ws-search-dialog"
          close={close}
        >
          <h2>Delete search engine</h2>
          <p>Are you sure you want to delete this search engine?</p>
          <div className="ws-actions">
            <button className="ws-button" onClick={close}>
              Cancel
            </button>
            <button
              className="ws-button main"
              onClick={() => {
                apply(remove, 'delete')
                close()
              }}
            >
              Delete
            </button>
          </div>
        </SettingsDialog>
      )}
    </>
  )
}
