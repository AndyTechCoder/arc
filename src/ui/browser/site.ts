import type { Page, Profile } from '../../shared/types'
import type { ExtensionInfo } from '../../shared/bridge'
import { isLocal, webURL } from '../../shared/urls'
import {
  current,
  dismiss,
  get,
  notifyError,
  pageById,
  patchWorkspace,
  present,
  request,
  toast,
  update,
  type BrowserState,
} from '../store'

function pageProfile(page: Page, s: BrowserState) {
  return s.data.profiles.find((p) => p.id === s.awake[page.id]?.profileId) ?? current(s).profile
}

// A refresh choice follows this hostname through new tabs, ports and
// restarts. Cookie and permission decisions remain scoped to their origin.
export function ignoresCache(page: Page, s: BrowserState = get()) {
  const host = webURL(page.url)?.hostname
  return !!host && !!pageProfile(page, s).ignoreCacheHosts?.includes(host)
}

export function chooseReload(page: Page, force: boolean) {
  const host = webURL(page.url)?.hostname
  if (!host || ignoresCache(page) === force) return
  update((s) => {
    const profile = pageProfile(page, s)
    const list = (profile.ignoreCacheHosts ??= [])
    if (force) list.push(host)
    else profile.ignoreCacheHosts = list.filter((h) => h !== host)
  })
}

export function developer(page: Page, s: BrowserState = get()) {
  const origin = webURL(page.url)?.origin
  if (!origin) return false
  const profile = pageProfile(page, s)
  return (
    profile.sites[origin]?.developer ??
    page.developer ??
    (s.data.settings.devLocalhost && isLocal(page.url))
  )
}
export function toggleDeveloper(page: Page) {
  const origin = webURL(page.url)?.origin
  if (!origin) return
  const enabled = !developer(page)
  update((s) => {
    const p = pageById(s, page.id)
    if (p) delete p.developer
    const site = (current(s).profile.sites[origin] ??= {})
    site.developer = enabled
  })
}
export function orderedExtensions(profile: Profile, items: ExtensionInfo[]) {
  const order = profile.pinnedExtensions ?? []
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
  return [...items].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
}
export function pinExtension(profileId: string, id: string) {
  patchWorkspace((d) => {
    const profile = d.profiles.find((p) => p.id === profileId)
    if (!profile) return
    const pins = (profile.pinnedExtensions ??= [])
    if (pins.includes(id)) pins.splice(pins.indexOf(id), 1)
    else pins.push(id)
  })
}
export function runExtension(
  profileId: string,
  ext: ExtensionInfo,
  source?: Element,
  tabId = current().status?.guestId,
) {
  const rect = source?.getBoundingClientRect()
  const anchor = rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : undefined
  dismiss()
  if (ext.action && tabId) {
    void window.arc.runExtension(profileId, ext.id, tabId, anchor).catch(notifyError)
  } else if (ext.popup || ext.options) {
    void request('extensions', {
      op: ext.popup ? 'open' : 'options',
      profileId,
      id: ext.id,
      anchor,
    }).catch(notifyError)
  } else if (ext.action) {
    toast('Open a website to use this extension.')
  } else {
    void request('command', { id: 'extensions' })
  }
}
export function openControl(cycle = false) {
  const s = get()
  const { page } = current()
  if (!page || !webURL(page.url)) {
    toast('Open a website to access Site Controls.')
    return
  }
  if (cycle && s.panel?.kind === 'site') {
    update((d) => {
      if (d.panel?.kind === 'site') d.panel.cycle = (d.panel.cycle ?? -1) + 1
    })
    return
  }
  const sidebar =
    !s.layout.sidebarHidden || s.edge ? document.querySelector('.sidebar .site-trigger') : null
  const anchor =
    document.querySelector(
      '.page-frame.active .normal-toolbar .site-trigger,.little-toolbar .site-trigger',
    ) ??
    sidebar ??
    document.querySelector('.page-frame.active .site-trigger')
  present({ kind: 'site', cycle: cycle ? 0 : undefined }, anchor)
}

export function releaseControl() {
  const panel = get().panel
  if (panel?.kind !== 'site' || panel.cycle === undefined) return
  update((s) => {
    if (s.panel?.kind === 'site') s.panel.released = true
  })
}
