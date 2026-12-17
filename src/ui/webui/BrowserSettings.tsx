import { useLayoutEffect, useRef, useState } from 'react'
import {
  Accessibility,
  ArrowLeft,
  CircleHelp,
  Download,
  ExternalLink,
  Gauge,
  Globe2,
  Languages,
  Menu,
  Palette,
  PanelsTopLeft,
  Power,
  Puzzle,
  Search,
  ShieldHalf,
  UserRound,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { watchHistorySwipe } from '../../shared/historySwipe'
import { swipeHistory } from '../browser/historySwipe'
import { settingsPages, settingsURL, type SettingsRoute } from '../../shared/browserSettings'
import type { Page } from '../../shared/types'
import { current, get, useUI } from '../store'
import { execute } from '../browser/actions'
import { guestAction, openSettingsRoute } from '../browser/navigation'
import { AppMark } from '../common/Icons'
import { Group, Jump, type SectionProps } from './Rows'
import { Other } from './Other'
import { SearchEngineSection } from './Search'
import { Privacy } from './Privacy'

const sections: [SettingsRoute | 'extensions', LucideIcon][] = [
  ['', UserRound],
  ['privacy', ShieldHalf],
  ['performance', Gauge],
  ['appearance', Palette],
  ['search', Search],
  ['defaultBrowser', PanelsTopLeft],
  ['onStartup', Power],
  ['languages', Languages],
  ['downloads', Download],
  ['accessibility', Accessibility],
  ['system', Wrench],
  ['extensions', Puzzle],
  ['help', Globe2],
]
const keywords: Partial<Record<SettingsRoute, string>> = {
  '': 'import bookmarks manage profile name account sidebar spaces',
  privacy: 'cookie banners ad blockers tracker',
  security:
    'secure dns service provider https encryption ads trackers protection boosts cloudflare google',
  content: 'site permissions devices',
  'content/all': 'cookies stored data delete reset permissions view sites',
  clearBrowserData: 'clear cache history cookies delete browsing data',
  search: 'include search suggestions default google bing duckduckgo ecosia kagi perplexity brave',
  searchEngines: 'site search shortcut keyword edit add',
  appearance: 'theme mode device dark light toolbar show full url customize space app icon',
  defaultBrowser: 'set default',
  onStartup: 'restore windows previous session warn before quitting',
  performance: 'sleep inactive tabs memory saver task manager',
  languages: 'translate translation spell check spelling language packs',
  downloads: 'folder ask save location files',
  accessibility: 'motion animate transitions sound effects keyboard shortcuts',
  system: 'developer mode localhost picture in picture video window dragging data folder',
  help: 'version updates report issue chromium build privacy',
}
function parent(route: SettingsRoute): SettingsRoute | undefined {
  if (route === 'searchEngines') return 'search'
  if (route === 'content' || route === 'security' || route === 'clearBrowserData') return 'privacy'
  if (route.startsWith('content/')) return 'content'
  return
}
function Section(props: SectionProps) {
  if (props.route === 'search' || props.route === 'searchEngines')
    return <SearchEngineSection {...props} />
  if (props.route === 'privacy' || parent(props.route)) return <Privacy {...props} />
  return <Other {...props} />
}
function Results({ query, go }: { query: string; go: SectionProps['go'] }) {
  const tokens = query.toLowerCase().trim().split(/\s+/)
  const results = (Object.keys(settingsPages) as SettingsRoute[]).filter((route) => {
    const text = (settingsPages[route] + ' ' + (keywords[route] ?? '')).toLowerCase()
    return tokens.every((token) => text.includes(token))
  })
  if (!results.length)
    return (
      <p className="ws-none" role="status">
        No settings found
      </p>
    )
  return (
    <Group title="Search results">
      {results.map((route) => (
        <Jump
          key={route}
          label={settingsPages[route]}
          detail={parent(route) ? settingsPages[parent(route)!] : undefined}
          action={() => go(route)}
        />
      ))}
    </Group>
  )
}

export function BrowserSettings({ page, route }: { page: Page; route: SettingsRoute }) {
  const mode = useUI((s) => s.options.mode)
  const profile = useUI((s) => current(s).profile)
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const reload = useUI((s) => s.settingsHistory[page.id]?.reload)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLElement>(null)
  const [scrolled, scroll] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, expand] = useState(false)
  const [drawer, show] = useState(false)
  const [narrow, collapse] = useState(false)
  const search = !!query.trim()
  const up = parent(route)
  const active = up ? (parent(up) ?? up) : route
  function reset() {
    setQuery('')
    expand(false)
    show(false)
  }
  function go(next: SettingsRoute) {
    reset()
    openSettingsRoute(page, next)
  }
  function back() {
    if (!up) return
    const stack = get().settingsHistory[page.id]
    if (stack?.entries[stack.index - 1]?.url === settingsURL(up)) void guestAction('back', page)
    else go(up)
  }
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface || drawer) return
    return watchHistorySwipe(
      surface,
      () => !!surface.closest('.page-frame.visible') && !get().panel,
      (distance, released) => swipeHistory(page.id, distance, released, surface),
      (notify) => window.arc.on('scrollPhase', notify),
    )
  }, [page.id, route, drawer, reload])
  useLayoutEffect(() => {
    if (!root.current) return
    const observer = new ResizeObserver(([entry]) => {
      collapse(entry.contentRect.width <= 980)
      if (entry.contentRect.width > 980) show(false)
    })
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    reset()
    content.current?.scrollTo(0, 0)
    if (current().page?.id !== page.id || get().panel || !get().focused) return
    if (up) content.current?.querySelector<HTMLButtonElement>('.ws-up')?.focus({ preventScroll: true })
    else if ((root.current?.clientWidth ?? 0) > 980) input.current?.focus({ preventScroll: true })
  }, [route, page.id, reload])
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
  }, [query])
  function focusSearch() {
    expand(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }
  const menu = (
    <nav aria-label="Settings sections" className="ws-nav">
      {sections.map(([key, Icon]) => (
        <div key={key}>
          {(key === 'languages' || key === 'extensions') && <hr />}
          <button
            aria-current={active === key && !search ? 'page' : undefined}
            onClick={() => {
              if (key === 'extensions') {
                reset()
                execute('extensions')
              } else go(key)
            }}
          >
            <Icon size={18} strokeWidth={2} />
            {key === 'extensions' ? (
              <>
                Extensions
                <ExternalLink size={17} />
              </>
            ) : (
              settingsPages[key]
            )}
          </button>
        </div>
      ))}
    </nav>
  )
  if (mode !== 'browser')
    return (
      <div ref={root} className="web-settings" data-dark={dark}>
        <div className="ws-none">
          <h1>Settings</h1>
          <p>Manage browser settings in a regular window.</p>
          <button className="ws-button" onClick={() => execute('browserSettings')}>
            Open Settings
          </button>
        </div>
      </div>
    )
  return (
    <div
      className="web-settings"
      ref={root}
      data-dark={dark}
      data-route={route}
      data-compact={narrow}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (drawer || expanded || query)) {
          e.preventDefault()
          e.stopPropagation()
          reset()
        }
      }}
    >
      <div className="history-swipe" aria-hidden="true">
        <ArrowLeft size={22} strokeWidth={2.25} />
      </div>
      <header className="ws-header" data-raised={scrolled || (!search && !!up)}>
        {(!narrow || !expanded) && (
          <div className="ws-brand">
            {narrow ? (
              <button
                aria-label="Main menu"
                aria-expanded={drawer}
                className="ws-round"
                onClick={() => show(!drawer)}
              >
                <Menu size={21} />
              </button>
            ) : (
              <AppMark size={25} />
            )}
            <h1>Settings</h1>
          </div>
        )}
        <div className="ws-search-area">
          <div className="ws-search" data-open={!narrow || expanded || search}>
            <button
              aria-label={narrow && expanded ? 'Exit search' : 'Search settings'}
              className="ws-round"
              data-settings-search
              onClick={() => (narrow && expanded ? reset() : focusSearch())}
            >
              {narrow && expanded ? <ArrowLeft size={20} /> : <Search size={17} strokeWidth={2.4} />}
            </button>
            <input
              type="text"
              aria-label="Search settings"
              placeholder="Search settings"
              ref={input}
              spellCheck={false}
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  reset()
                }
              }}
            />
            {query && (
              <button
                className="ws-round"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('')
                  input.current?.focus()
                }}
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="ws-body">
        {!narrow && menu}
        <main ref={content} onScroll={(e) => scroll(e.currentTarget.scrollTop > 0)}>
          <div className="ws-column">
            {search ? (
              <Results query={query} go={go} />
            ) : up ? (
              <article className="ws-card ws-subpage">
                <div className="ws-row ws-toprow">
                  <button
                    className="ws-round ws-up"
                    aria-label={'Back to ' + settingsPages[up]}
                    onClick={back}
                  >
                    <ArrowLeft size={20} />
                  </button>
                  <h2>{settingsPages[route]}</h2>
                  <button className="ws-round" aria-label="Help" onClick={() => execute('helpCenter')}>
                    <CircleHelp size={18} />
                  </button>
                </div>
                <Section key={route + profile.id + reload} route={route} profile={profile} go={go} />
              </article>
            ) : (
              <Section key={route + profile.id + reload} route={route} profile={profile} go={go} />
            )}
          </div>
        </main>
      </div>
      {narrow && drawer && (
        <>
          <button className="ws-backdrop" aria-label="Dismiss menu" onClick={() => show(false)} />
          <div className="ws-drawer">
            <div className="ws-brand">
              <AppMark size={24} />
              <h1>Settings</h1>
            </div>
            {menu}
          </div>
        </>
      )}
    </div>
  )
}
