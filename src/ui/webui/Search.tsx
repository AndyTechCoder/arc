import { useId, useLayoutEffect, useRef, useState } from 'react'
import { SiteIcon } from './SettingsIcons'
import { SiteListIcon } from './SiteListControls'
import { SettingsDialog } from './SettingsDialog'
import { openURL } from '../browser/navigation'
import { engineRows } from '../../shared/engines'
import { SearchLists } from './SearchLists'
import { searchOrigin, searchProvider } from '../../shared/urls'
import { defaultChoice, offersSuggestions } from '../../shared/search'

import { useUI } from '../store'
import { useSuggestionBlocker } from '../common/Blockers'
import { setProfileEngine } from '../settings/searchEngine'
import { editProfile, Group, Jump, Switch, type SectionProps } from './Rows'

export function SearchSuggestions({
  profile: p,
  googleServices = false,
}: Pick<SectionProps, 'profile'> & { googleServices?: boolean }) {
  const suggested = useUI((s) => p.suggest ?? s.data.settings.suggest)
  const available = offersSuggestions(p)
  const controller = useSuggestionBlocker(p.id)
  return (
    <Switch
      label={googleServices ? 'Improve search suggestions' : 'Include search engine suggestions'}
      detail={
        googleServices && available
          ? 'When you type a search in the Command Bar, Arc Rebuilt sends what you type to your default search engine to get better suggestions. This is off in Incognito.'
          : 'Send what you type to your search engine for suggestions. Available with Google, Bing and DuckDuckGo.'
      }
      value={!controller && available && suggested}
      enforcedBy={controller?.name}
      disabled={!!controller || !available}
      change={(value) =>
        editProfile(p.id, (q) => {
          q.suggest = value
        })
      }
    />
  )
}

type Choice = { id: string; label: string; template: string }
type ProfileProps = Pick<SectionProps, 'profile'>

function choices(p: ProfileProps['profile']) {
  const engines: Choice[] = engineRows(p).map(({ engine, name, template }) => ({
    id: engine,
    label: name,
    template,
  }))
  function include(id: string, search: ReturnType<typeof searchProvider>, suffix = '') {
    if (search?.site !== undefined)
      engines.push({
        id,
        label: search.name + ' (' + searchOrigin(search.template) + ')' + suffix,
        template: search.template,
      })
  }
  include(defaultChoice(p), searchProvider(p))
  if (p.extensionSearch && p.defaultSearchId !== undefined)
    include(
      'site:' + p.defaultSearchId,
      searchProvider({ ...p, extensionSearch: undefined }),
      ' · Previous default',
    )
  return engines
}

function EngineDialog({ profile: p, close }: ProfileProps & { close: () => void }) {
  const group = useId()
  const items = choices(p)
  const [picked, choose] = useState<Choice | undefined>(() =>
    items.find((row) => row.id === defaultChoice(p)),
  )
  // A replacement in another window must never inherit an approval for
  // a different search template behind the same shortcut.
  const selected = items.find((row) => row.id === picked?.id && row.template === picked.template)
  const current = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    current.current?.closest('label')?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id])
  return (
    <SettingsDialog className="ws-exception-dialog ws-engine-picker" title="Search engine" close={close}>
      <div className="ws-picker-title">
        <h2 tabIndex={-1} data-initial-focus>
          Search engine
        </h2>
        <div>
          Choose a search engine for the “<bdi>{p.name}</bdi>” Profile
        </div>
      </div>
      <div className="ws-picker-scroll">
        <div
          role="radiogroup"
          aria-label="Search engines"
          onKeyDown={(e) => {
            if (e.key !== 'Home' && e.key !== 'End') return
            if (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return
            const options = e.currentTarget.querySelectorAll('input')
            const input = options[e.key === 'Home' ? 0 : options.length - 1]
            if (!input) return
            e.preventDefault()
            input.focus({ preventScroll: true })
            input.click()
          }}
        >
          {items.map((item) => (
            <label key={item.id}>
              <SiteListIcon
                profileId={p.id}
                site={searchOrigin(item.template)}
                template={item.template}
              />
              <bdi title={item.label}>{item.label}</bdi>
              <input
                type="radio"
                name={group}
                ref={selected === item ? current : undefined}
                checked={selected === item}
                onChange={() => choose(item)}
              />
            </label>
          ))}
        </div>
      </div>
      <div className="ws-actions">
        <button className="ws-button" onClick={close}>
          Cancel
        </button>
        <button
          className="ws-button main"
          disabled={!selected}
          onClick={() => {
            if (selected) setProfileEngine(p, selected.id, selected.template)
            close()
          }}
        >
          Set as default
        </button>
      </div>
    </SettingsDialog>
  )
}

function CurrentEngine({ profile: p }: ProfileProps) {
  const id = defaultChoice(p)
  const [opened, setOpened] = useState<string>()
  if (opened && opened !== id) setOpened(undefined)
  const provider = searchProvider(p)
  const origin = provider && searchOrigin(provider.template)
  const detail =
    p.extensionSearch && provider
      ? 'Controlled by ' + p.extensionSearch.extensionName + ' · ' + origin
      : provider?.site !== undefined
        ? origin
        : undefined
  return (
    <>
      <div className="ws-current-engine">
        <SiteListIcon profileId={p.id} site={origin} template={provider?.template} />
        <span className="ws-name">
          <bdi>{provider?.name ?? 'Choose a search engine'}</bdi>
          {detail && <span className="ws-detail">{detail}</span>}
        </span>
        <button className="ws-button" aria-haspopup="dialog" onClick={() => setOpened(id)}>
          Change
        </button>
      </div>
      {opened === id && <EngineDialog profile={p} close={() => setOpened(undefined)} />}
    </>
  )
}

export function SearchEngineSection({ profile: p, route, go, siteFilter }: SectionProps) {
  const current = <CurrentEngine key={p.id} profile={p} />
  if (route === 'search')
    return (
      <>
        <Group title="Search engine">
          <div className="ws-search-provider">
            Search engine
            <div className="ws-detail">
              The search engine you choose will be used for searches from the Command Bar. For sites with
              a shortcut, press Tab to search there.{' '}
              <button
                role="link"
                className="ws-link"
                aria-label="Learn more about default search engines"
                onClick={() =>
                  openURL(
                    'https://github.com/AndyTechCoder/arc/blob/main/docs/privacy.md#what-happens-when-you-type',
                  )
                }
              >
                Learn more
              </button>
            </div>
            {current}
          </div>
          <Jump label="Manage search engines and site search" action={() => go('searchEngines')}>
            <SiteIcon name="cr:chevron-right" className="ws-site-arrow" />
          </Jump>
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
