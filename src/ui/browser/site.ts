import type { Page, Profile } from '../../shared/types'
import type { ExtensionInfo } from '../../shared/bridge'
import { webURL } from '../../shared/urls'
import { developerMode } from '../../shared/developerMode'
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
  return developerMode(pageProfile(page, s), page, s.data.settings.devLocalhost)
}
export function toggleDeveloper(page: Page) {
  const host = webURL(page.url)?.hostname
  if (!host) return
  const enabled = !developer(page)
  update((s) => {
    const p = pageById(s, page.id)
    if (p) delete p.developer
    const profile = pageProfile(page, s)
    profile.developerHosts = { ...profile.developerHosts, [host]: enabled }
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
  } else if (
    tabId &&
    (ext.permissions?.includes('sidePanel') || ext.optionalPermissions?.includes('sidePanel'))
  ) {
    void request('extensionPanel', { op: 'open', profileId, id: ext.id, tabId })
      .then((opened) => {
        if (!opened) toast('This extension has no side panel on this page.')
      })
      .catch(notifyError)
  } else if (ext.popup || ext.options) {
    void request('extensions', {
      op: ext.popup ? 'open' : 'options',
      profileId,
      id: ext.id,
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
  present({ kind: 'site', cycle: cycle ? 0 : undefined }, siteAnchor())
}

// A local developer toolbar has an info button as a fallback. Prefer the
// visible Site Controls sliders when the sidebar or a regular toolbar owns them.
export function siteAnchor() {
  const s = get()
  const triggers = [
    document.querySelector(
      '.page-frame.active .normal-toolbar .site-trigger,.little-toolbar .site-trigger',
    ),
    !s.layout.sidebarHidden || s.edge ? document.querySelector('.sidebar .site-trigger') : null,
    document.querySelector('.page-frame.active .dev-toolbar .site-trigger'),
  ]
  return triggers.find((el) => el && el.getClientRects().length)
}

export function releaseControl() {
  const panel = get().panel
  if (panel?.kind !== 'site' || panel.cycle === undefined) return
  update((s) => {
    if (s.panel?.kind === 'site') s.panel.released = true
  })
}
