import { HistoryShield } from '../browser/HistoryShield'
import { ImportData } from './ImportData'
import { ResetProfileSettings } from './ResetProfileSettings'
import { DeleteBrowsingData } from './DeleteBrowsingData'
import { SettingsSurface } from './SettingsDialog'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, CircleHelp, ListFilter } from 'lucide-react'
import { sections, SectionIcon, OutboundIcon, SiteIcon } from './SettingsIcons'
import {
  settingsPages,
  settingsRoute,
  settingsURL,
  siteSettingsOrigin,
  siteSettingsEntry,
  type SettingsRoute,
} from '../../shared/browserSettings'
import type { Page } from '../../shared/types'
import { current, get, useUI } from '../store'
import { execute } from '../browser/actions'
import { guestAction, openSettingsRoute, openWebUI } from '../browser/navigation'
import { webSearchURL } from '../../shared/webUI'
import { useWebUI, WebDrawer, WebHeader } from './WebUI'
import { Group, Jump, type SectionProps } from './Rows'
import { Fonts } from './Fonts'
import { Dictionary } from './Dictionary'
import { Other } from './Other'
import { ProfileSettings } from './ProfileSettings'
import { SearchEngineSection } from './Search'
import { AllSites, type AllSitesReturn } from './AllSites'
import { permissionCategory } from './SiteCategories'
import { SiteIndex, type SiteReturn } from './SiteIndex'
import { Privacy } from './Privacy'
import { siteTitle, SiteDetails } from './SiteDetails'

const keywords: Partial<Record<SettingsRoute, string>> = {
  '': 'import export html bookmarks your profile manage profile name account sidebar spaces',
  importData: 'import bookmarks html json file switch from arc transfer sidebar history favorites',
  googleServices:
    'improve search engine suggestions autocomplete searches and urls address bar command bar',
  manageProfile:
    'edit change profile name icon avatar image picture spaces rename pick a theme color custom hue emoji',
  autofill: 'manage forms addresses payments',
  passwords: 'manage passwords fill credentials logins username',
  payments: 'autofill credit debit cards fill payments',
  addresses: 'autofill fill saved contact phone number email street shipping zip code',
  privacy: 'cookie banners ad blockers tracker do not track dnt',
  cookies:
    'third party cookies privacy block allow cross site opt out opt-out requests global privacy control gpc do not track dnt',
  security:
    'secure dns service provider always use secure connections https encryption insecure public private warnings incognito ads trackers protection boosts cloudflare google',
  content: 'site permissions devices',
  'content/all': 'cookies stored data delete reset permissions view sites',
  clearBrowserData:
    'clear cache history download history cookies site settings permissions delete browsing data',
  search: 'include search suggestions default google bing duckduckgo ecosia kagi perplexity brave yahoo',
  searchEngines: 'site search shortcut keyword edit add',
  ai: 'arc max tidy tabs download titles chatgpt instant links preview intelligence',
  appearance:
    'page zoom font size keyboard tab links form fields show warning before quitting split view drag and drop',
  'appearance/options':
    'side panel position left right reading list extension theme mode device dark light toolbar show full url customize space app icon websites theme data',
  fonts:
    'customize fonts size minimum serif fixed-width monospace sans-serif standard mathematical tiny huge',
  'content/storageAccess': 'sites storage access embedded content third-party cookies',
  'content/zoomLevels': 'zoom exceptions site magnification reset',
  handlers: 'email mailto web calendar webcal links protocol sites default',
  'content/pdfDocuments': 'download pdfs open in arc viewer files',
  defaultBrowser: 'set default',
  onStartup: 'restore windows previous session warn before quitting',
  performance:
    'always keep these sites active exceptions sleep inactive tabs appearance memory saver moderate balanced maximum pause cpu background performance issue alerts task manager energy battery saver mode power charging unplugged speed preload pages standard extended preloading connections',
  editDictionary: 'spelling dictionary custom words learn learned import remove',
  languages:
    'preferred languages add websites automatically translate pages translation never offer sites spell check spelling language packs fallback text encoding charset utf-8',
  downloads: 'folder ask save location files',
  'downloads/options':
    'open folder restore default location save captures screenshots automatically library',
  accessibility:
    'motion animate transitions sound effects keyboard shortcuts include favorites numbered tabs navigate pages text cursor caret browsing f7 show a quick highlight on the focused object clipboard confirmations copy images videos captions swipe trackpad gestures accessibility features chrome web store',
  system:
    'graphics hardware acceleration gpu rendering webgl 3d video github live folders pull requests developer mode localhost json formatter raw parsed picture in picture video window dragging data folder',
  safetyCheck: 'safety recommendations permissions removed unused sites review granted allow again',
  resetProfileSettings: 'reset settings disable extensions site permissions search engine languages',
  help: 'version chromium build credits open source',
  'help/options': 'updates report issue privacy urls information',
}
function parent(route: SettingsRoute): SettingsRoute | undefined {
  if (
    route === 'manageProfile' ||
    route === 'googleServices' ||
    route === 'importData' ||
    route === 'onStartup'
  )
    return ''
  if (route === 'safetyCheck') return 'privacy'
  if (route === 'appearance/options') return 'appearance'
  if (route === 'downloads/options') return 'downloads'
  if (route === 'help/options') return 'help'
  if (route === 'resetProfileSettings') return 'reset'
  if (route === 'payments' || route === 'addresses' || route === 'passwords') return 'autofill'
  if (route === 'fonts') return 'appearance'
  if (route === 'editDictionary') return 'languages'
  if (route === 'searchEngines') return 'search'
  if (route === 'content' || route === 'cookies' || route === 'security' || route === 'clearBrowserData')
    return 'privacy'
  if (route === 'handlers' || route.startsWith('content/')) return 'content'
  return
}
function Section(props: SectionProps & { pageId: string }) {
  if (
    props.route === 'manageProfile' ||
    props.route === 'autofill' ||
    parent(props.route) === 'autofill'
  )
    return <ProfileSettings {...props} />
  if (props.route === 'search' || props.route === 'searchEngines')
    return <SearchEngineSection {...props} />
  if (props.route === 'fonts') return <Fonts {...props} />
  if (props.route === 'editDictionary') return <Dictionary key={props.profile.id} {...props} />
  if (props.route.endsWith('/options')) return <Other {...props} />
  if (props.route === 'privacy' || parent(props.route)) return <Privacy {...props} />
  return <Other {...props} />
}
function Results({ query, go }: { query: string; go: SectionProps['go'] }) {
  const tokens = query.toLowerCase().trim().split(/\s+/)
  const mac = useUI((s) => s.platform === 'darwin')
  const results = (Object.keys(settingsPages) as SettingsRoute[]).filter((route) => {
    const extra =
      mac && route === 'system' ? ' offer paste and go clipboard copied link new tab command bar' : ''
    const text = (settingsPages[route] + ' ' + (keywords[route] ?? '') + extra).toLowerCase()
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
          detail={parent(route) !== undefined ? settingsPages[parent(route)!] : undefined}
          action={() => go(route)}
        />
      ))}
    </Group>
  )
}

export function BrowserSettings({
  page,
  route,
  visible,
}: {
  page: Page
  route: SettingsRoute
  visible: boolean
}) {
  const mode = useUI((s) => s.options.mode)
  const profile = useUI((s) => current(s).profile)
  const frame = useWebUI(page, 981, false, undefined, (text) => webSearchURL('arc://settings', text))
  const { dark, root, input, reload, narrow, search, reset, query, drawer, expanded } = frame
  const content = useRef<HTMLElement>(null)
  const [scrolled, scroll] = useState(false)
  const [sites, filterSites] = useState('')
  const [siteReturn, rememberSites] = useState<SiteReturn>()
  const previous =
    siteReturn?.profile === profile.id && siteReturn.page === page.id && siteReturn.reload === reload
      ? siteReturn
      : undefined
  const from = useUI((s) => {
    const stack = s.webUIHistory[page.id]
    return stack?.entries[stack.index - 1]?.url
  })
  const origin = siteSettingsOrigin(page.url)
  const category = !origin && !!permissionCategory(route)
  const allSites = !origin && route === 'content/all'
  const engines = !origin && route === 'searchEngines'
  const sitePage =
    category ||
    allSites ||
    route === 'content/pdfDocuments' ||
    route === 'content/zoomLevels' ||
    route === 'handlers'
  const [inventoryReturn, rememberInventory] = useState<
    AllSitesReturn & { profile: string; page: string; route: SettingsRoute; reload: typeof reload }
  >()
  const backToSites =
    inventoryReturn?.profile === profile.id &&
    inventoryReturn.page === page.id &&
    inventoryReturn.reload === reload &&
    inventoryReturn.route === route
      ? inventoryReturn
      : undefined
  const fromRoute = origin && from ? settingsRoute(from) : undefined
  const fromPermission = fromRoute && permissionCategory(fromRoute)?.route
  const importing = route === 'importData'
  const deleting = route === 'clearBrowserData'
  const resetting = route === 'resetProfileSettings'
  const up =
    (origin || route === 'cookies' || route === 'safetyCheck') && from === settingsURL('content')
      ? 'content'
      : (route === 'security' || route === 'passwords') && from === settingsURL('safetyCheck')
        ? 'safetyCheck'
        : route === 'cookies' && from === settingsURL('content/storageAccess')
          ? 'content/storageAccess'
          : origin
            ? fromRoute === 'cookies'
              ? 'cookies'
              : fromPermission || 'content/all'
            : parent(route)
  const active =
    origin || route === 'cookies' || route === 'safetyCheck'
      ? 'privacy'
      : up !== undefined
        ? (parent(up) ?? up)
        : route
  function go(next: SettingsRoute) {
    frame.collapseSearch()
    openSettingsRoute(page, next)
  }
  function back() {
    if (up === undefined) return
    const stack = get().webUIHistory[page.id]
    if (stack?.entries[stack.index - 1]?.url === settingsURL(up)) void guestAction('back', page)
    else go(up)
  }
  useLayoutEffect(() => {
    if (!query) frame.collapseSearch()
    if (!origin && !allSites && route !== 'cookies') rememberInventory(undefined)
    filterSites(allSites || route === 'cookies' ? (backToSites?.filter ?? '') : '')
    const restore = route === 'content' && previous
    content.current?.scrollTo(0, restore ? restore.scroll : 0)
    if (current().page?.id !== page.id || get().panel || !get().focused) return
    if (restore) {
      const row = Array.from(
        content.current?.querySelectorAll<HTMLButtonElement>('.ws-site-index button') ?? [],
      ).find((el) => el.getAttribute('aria-label') === restore.label)
      if (row) {
        row.focus({ preventScroll: true })
        return
      }
    }
    if (up !== undefined)
      content.current?.querySelector<HTMLButtonElement>('.ws-up')?.focus({ preventScroll: true })
    else if ((root.current?.clientWidth ?? 0) > 980) input.current?.focus({ preventScroll: true })
  }, [route, page.id, origin, reload])
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
  }, [query, sites])
  const menu = (
    <nav aria-label="Settings sections" className="ws-nav">
      {sections.map((key) => (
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
            <SectionIcon section={key} />
            {key === 'extensions' ? (
              <>
                Extensions
                <OutboundIcon />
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
      data-route={origin ? 'content/siteDetails' : route}
      data-compact={narrow}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
        if (e.key === 'Escape' && (drawer || expanded || query)) {
          e.preventDefault()
          e.stopPropagation()
          reset()
        }
      }}
    >
      <HistoryShield />
      <WebHeader title="Settings" frame={frame} raised={scrolled || (!search && up !== undefined)} />
      <div className="ws-body" inert={drawer} tabIndex={-1}>
        {!narrow && menu}
        <main ref={content} onScroll={(e) => scroll(e.currentTarget.scrollTop > 0)}>
          <SettingsSurface value={root}>
            <div className="ws-column">
              {search ? (
                <Results query={query} go={go} />
              ) : up !== undefined && !deleting && !resetting && !importing ? (
                <article className="ws-card ws-subpage" data-permission-page={sitePage || undefined}>
                  <div className="ws-row ws-toprow">
                    <button
                      className="ws-round ws-up"
                      aria-label={'Back to ' + settingsPages[up]}
                      onClick={back}
                    >
                      {origin || sitePage || route === 'content' || route === 'safetyCheck' ? (
                        <SiteIcon name="cr:arrow-back" />
                      ) : (
                        <ArrowLeft size={20} />
                      )}
                    </button>
                    <h2 title={origin}>{origin ? siteTitle(origin) : settingsPages[route]}</h2>
                    {!origin && !sitePage && !engines && (
                      <button
                        className="ws-round"
                        aria-label="Help"
                        onClick={() => execute('helpCenter')}
                      >
                        {route === 'content' || route === 'safetyCheck' ? (
                          <SiteIcon name="cr:help" />
                        ) : (
                          <CircleHelp size={18} />
                        )}
                      </button>
                    )}
                    {(route === 'cookies' || category || allSites || engines) && (
                      <label className="ws-cookie-filter">
                        {category || allSites || engines ? (
                          <SiteIcon name="settings20:filter-list" />
                        ) : (
                          <ListFilter size={14} aria-hidden="true" />
                        )}
                        <input
                          type="search"
                          placeholder="Filter sites on page"
                          aria-label="Filter sites on page"
                          value={sites}
                          onChange={(e) => filterSites(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                            if (e.key === 'Escape' && sites) {
                              e.preventDefault()
                              e.stopPropagation()
                              filterSites('')
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {origin ? (
                    <SiteDetails
                      key={origin + profile.id + reload}
                      profile={profile}
                      origin={origin}
                      visible={visible}
                    />
                  ) : route === 'content' ? (
                    <SiteIndex
                      key={profile.id + reload}
                      profile={profile}
                      go={go}
                      details={(site) => openWebUI(page, siteSettingsEntry(site).url)}
                      previous={previous}
                      remember={(value) =>
                        rememberSites({
                          ...value,
                          scroll: content.current?.scrollTop ?? 0,
                          page: page.id,
                          profile: profile.id,
                          reload,
                        })
                      }
                    />
                  ) : allSites || (route === 'cookies' && sites.trim()) ? (
                    <AllSites
                      key={route + profile.id + reload}
                      profile={profile}
                      visible={visible}
                      filter={sites}
                      previous={backToSites}
                      details={(value) => {
                        rememberInventory({
                          ...value,
                          profile: profile.id,
                          page: page.id,
                          route,
                          reload,
                        })
                        openWebUI(page, siteSettingsEntry(value.origin).url)
                      }}
                    />
                  ) : (
                    <Section
                      pageId={page.id}
                      siteFilter={category || engines ? sites : undefined}
                      viewSite={(site) => openWebUI(page, siteSettingsEntry(site).url)}
                      key={route + profile.id + reload}
                      route={route}
                      profile={profile}
                      go={go}
                    />
                  )}
                </article>
              ) : (
                <Section
                  pageId={page.id}
                  key={route + profile.id + reload}
                  route={deleting ? 'privacy' : resetting ? 'reset' : importing ? '' : route}
                  profile={profile}
                  go={go}
                />
              )}
            </div>
            {importing && <ImportData key={profile.id + reload} profile={profile} close={back} />}
            {resetting && (
              <ResetProfileSettings key={profile.id + reload} profile={profile} close={back} />
            )}
            {deleting && <DeleteBrowsingData key={profile.id + reload} profile={profile} close={back} />}
          </SettingsSurface>
        </main>
      </div>
      <WebDrawer title="Settings" frame={frame}>
        {menu}
      </WebDrawer>
    </div>
  )
}
