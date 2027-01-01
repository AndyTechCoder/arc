import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import { reviewAccess, requestsNativeMessaging } from '../shared/extensionCompatibility'
import { extensionLabel, manifestAccess, shortcutAccess } from './extensionAccess'
import { bindExtensionPermissions, hasOptional } from './extensionPermissions'
import { resources } from './extensionResources'
import { bindExtensionNotifications, extensionNotifications } from './extensionNotifications'
import { bindExtensionManagement } from './extensionManagement'
import { bindExtensionButtons } from './extensionButtons'
import { bindExtensionPanels, panelController } from './extensionPanels'
import { bindPageRules } from './extensionPageRules'
import { bindExtensionSpeech } from './extensionSpeech'
import { bindExtensionBookmarks } from './extensionBookmarks'
import { bindExtensionReadingList } from './extensionReadingList'
import { bindExtensionOmnibox } from './extensionOmnibox'
import { awaitExtensionActivation, bindExtensionLifecycle, extensionLoaded } from './extensionLifecycle'
import { bindExtensionContent } from './extensionContent'
import { contentControls } from './extensionLimits'
import { bindExtensionFonts, extensionFonts } from './extensionFonts'
import { bindExtensionPrivacy, extensionPrivacy } from './extensionPrivacy'
import { bindExtensionBrowsingData } from './extensionBrowsingData'
import { bindExtensionHistory, extensionHistory } from './extensionHistory'
import { bindExtensionDownloads } from './extensionDownloads'
import { extensionWindows } from './extensionWindows'
import { bindExtensionNavigation } from './extensionNavigation'
import { bindTabAccess } from './extensionTabAccess'
import { watchStore } from './extensionSchedule'
import { bindExtensionMenus, extensionPageMenus, forgetExtensionMenus } from './extensionPageMenus'
import { assignTabDetails, extensionAccessChanged, registerExtensionTab } from './extensionTabs'
import { session, webContents, type Session, type WebContents } from 'electron'
import { askSheet } from './sheets'
import { changeExtensionPin, restoreContentBlocker } from './extensionPreferences'
import { bindExtensionCommands, refreshExtensions } from './extensionIndex'
import { startCommandScopes } from './extensionScope'
import { reconcileSearch } from './extensionSearch'
import { join, isAbsolute } from 'node:path'
import { extensionPath, storeRootFor } from './extensionPaths'
import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { ExtensionInfo } from '../shared/bridge'
import { bindActionPopups, positionActionPopup } from './extensionWindow'
import { addExtensionMethod, bindExtensionListeners } from './extensionHost'
import { languageOrder } from '../shared/webLanguages'
import { bindRequestRules, initialRequestRules } from './netRules/controller'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, uninstallExtension, loadAllExtensions } from 'electron-chrome-web-store'
import { broadcast, fromGuest, send, type WindowContext } from './windows'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'

export function startExtensionIcons() {
  // Only browser chrome resolves dynamic action icons.
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)
}
const fromBrowser = new WeakSet<WebContents>()
function browserSelection(guest: WebContents, change: () => void) {
  fromBrowser.add(guest)
  try {
    change()
  } finally {
    fromBrowser.delete(guest)
  }
}
const ready = new WeakMap<Session, Promise<void>>()

export function startExtensions(ctx: WindowContext, ses: Session, profileId: string) {
  if (ready.has(ses) || ctx.options.mode === 'incognito' || !ses.getStoragePath()) return
  const library = ctx.library
  const windowAPI = extensionWindows(ctx, ses, profileId)
  const { owner } = windowAPI
  const updates = watchStore(ses, ctx, profileId, owner)
  for (const type of ['frame', 'service-worker'] as const) {
    ses.registerPreloadScript({
      id: 'arc-extension-namespaces-' + type,
      type,
      filePath: join(__dirname, 'extension-namespaces.cjs'),
    })
  }
  const extensions = new ElectronChromeExtensions({
    session: ses,
    assignTabDetails,
    ...windowAPI.impl,
    selectTab: (tab) => {
      if (fromBrowser.has(tab)) return
      const c = fromGuest(tab)
      if (c && !tab.isDestroyed()) send(c, 'selectGuest', tab.id)
    },
    removeTab: (tab) => {
      const c = fromGuest(tab)
      if (c && !tab.isDestroyed()) send(c, 'closeGuest', tab.id)
    },
    // Runtime permissions are handled below. Fail closed if the host
    // cannot register the browser's revocable implementation.
    requestPermissions: async () => false,
  })
  bindExtensionListeners(ses)
  // Chromium reads the selected list here, before HTTP fallbacks and
  // quality weights. Electron's session.setUserAgent only changes HTTP.
  addExtensionMethod(ses, 'arc.acceptLanguages', (ext) => {
    const active = ses.extensions.getExtension(ext.id)
    const profile = ctx.shared.data.profiles.find((p) => p.id === profileId)
    if (!profile || !active || active.path !== ext.path || active.version !== ext.version)
      throw Error('Extension is no longer available.')
    const selected = languageOrder(profile.webLanguages)
    return selected.length ? selected : undefined
  })
  startCommandScopes(ctx, ses, profileId)
  bindExtensionCommands(ses, ctx.shared, profileId)
  bindExtensionManagement(ses, () => disabledExtensions(ctx, profileId))
  bindRequestRules(ses, ctx, profileId)
  windowAPI.bind()
  bindTabAccess(ses)
  bindExtensionNavigation(ses)
  bindExtensionNotifications(ses, library, profileId)
  bindExtensionButtons(ses, ctx.shared, profileId)
  bindActionPopups(ses, profileId)
  bindExtensionBookmarks(ses, library, profileId)
  bindPageRules(ses, library, ctx.shared, profileId)
  bindExtensionReadingList(ses, library, profileId)
  bindExtensionLifecycle(ses, ctx, profileId)
  bindExtensionOmnibox(ses, library, profileId)
  bindExtensionPanels(ses, library, profileId, ctx.shared)
  for (const type of ['frame', 'service-worker'] as const) {
    ses.registerPreloadScript({
      id: 'arc-extension-tabs-' + type,
      type,
      filePath: join(__dirname, 'extension-tabs.cjs'),
    })
  }
  // Only the matching extension's top frame receives a sizing request.
  ses.registerPreloadScript({
    id: 'arc-extension-size',
    type: 'frame',
    filePath: join(__dirname, 'extension-popup.cjs'),
  })
  extensions.on('browser-action-popup-created', (popup) => positionActionPopup(profileId, popup))
  const changed = (removed?: string) => {
    queueMicrotask(() => extensionAccessChanged(ses))
    refreshExtensions(ses, profileId, removed)
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  bindExtensionPermissions(ses, library, profileId, owner, (id, delta) => {
    extensionHistory(ses)?.permissionsChanged(id, delta)
    if (delta.includes('privacy')) extensionPrivacy(ses)?.permissionsChanged()
    if (delta.includes('fontSettings')) extensionFonts(ses)?.permissionsChanged()
    if (delta.includes('contentSettings')) contentControls.get(ses)?.permissionsChanged(id)
    if (delta.includes('contextMenus')) forgetExtensionMenus(ses, id)
    if (delta.includes('sidePanel')) {
      const ext = ses.extensions.getExtension(id)
      if (!ext || !hasOptional(ses, ext, 'sidePanel')) panelController(ses)?.forget(id)
    }
    if (delta.includes('notifications')) extensionNotifications(ses)?.permissionsChanged(id)
    changed()
  })
  // Restore managed optional grants before loading a worker's saved menu
  // or subscribing to downloads, visits and recently closed tabs.
  bindExtensionMenus(ses, library, profileId)
  bindExtensionContent(ses, ctx, profileId)
  bindExtensionFonts(ses, ctx, profileId)
  bindExtensionPrivacy(ses, ctx, profileId)
  bindExtensionSpeech(ses, ctx.shared, profileId)
  bindExtensionDownloads(ses, library, profileId, owner)
  bindExtensionHistory(ses, library, ctx.shared, profileId, owner)
  bindExtensionBrowsingData(ses, library, ctx.shared, profileId, owner)
  const installing = new Set<string>()
  whenExtensionLoads(ses, (ext) => {
    if (updates.applying(ext.id)) return
    if (installing.delete(ext.id) && storeExtension(ses, ext.path)) {
      changeExtensionPin(ctx, profileId, ext.id, true)
      extensionLoaded(ses, ext, 'install')
    }
    changed()
  })
  whenExtensionUnloads(ses, (ext) => {
    if (!updates.applying(ext.id)) changed(ext.id)
  })
  const extensionsPath = extensionPath(ses)
  const disabled = disabledExtensions(ctx, profileId)
  const task = installChromeWebStore({
    session: ses,
    extensionsPath,
    autoUpdate: false,
    loadExtensions: !disabled.length,
    allowUnpackedExtensions: false,
    minimumManifestVersion: 3,
    beforeInstall: async ({ frame, manifest, localizedName, id, icon }) => {
      const origin = webURL(frame.url)?.origin
      const guest = webContents.fromFrame(frame)
      const owner = guest && fromGuest(guest)
      if (
        !owner ||
        !/^[a-p]{32}$/.test(id) ||
        manifest.manifest_version !== 3 ||
        frame !== guest.mainFrame ||
        guest.session !== ses ||
        origin !== 'https://chromewebstore.google.com' ||
        !owner.window.isFocused()
      )
        return { action: 'deny' }
      if (disabledExtensions(ctx, profileId).some((item) => item.id === id)) {
        send(owner, 'toast', 'This extension is off. Enable it in Manage Extensions.')
        return { action: 'deny' }
      }
      // Some extensions declare access only under content_scripts. Include
      // those match patterns even without an explicit host_permissions list.
      const access = reviewAccess([
        ...shortcutAccess(manifest),
        ...(manifest.permissions ?? []),
        ...(manifest.host_permissions ?? []),
        ...(manifest.content_scripts ?? []).flatMap((script) => script.matches ?? []),
      ])
      const clean = (s: string) =>
        String(s)
          .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/gu, ' ')
          .trim()
      const name = clean(localizedName || manifest.name)
      if (!name || name.length > 256 || !access) return { action: 'deny' }
      const limited = library.get<string[]>('extension-site-limits-' + profileId, [])
      const choice = await askSheet(
        owner,
        {
          kind: 'install',
          limitedSites: Array.isArray(limited) && limited.includes(id),
          id: uid(),
          name,
          guestId: guest.id,
          icon:
            icon?.isEmpty() === false ? icon.resize({ width: 128, height: 128 }).toDataURL() : undefined,
          access,
          nativeMessaging: requestsNativeMessaging(manifest),
        },
        guest,
      )
      if (
        choice !== 'accept' ||
        guest.isDestroyed() ||
        frame.isDestroyed() ||
        guest.mainFrame !== frame ||
        webURL(frame.url)?.origin !== origin ||
        owner.window.isDestroyed() ||
        !owner.window.isFocused() ||
        disabledExtensions(owner, profileId).some((item) => item.id === id)
      )
        return { action: 'deny' }
      installing.add(id)
      return { action: 'allow' }
    },
  })
    .then(async () => {
      if (!disabled.length) return
      // Skip disabled directories before any of their scripts can start. The
      // store's own loader still resolves versions and starts enabled workers.
      const dirs = await readdir(extensionsPath, { withFileTypes: true }).catch(
        (e: NodeJS.ErrnoException) => {
          if (e.code === 'ENOENT') return []
          throw e
        },
      )
      for (const dir of dirs) {
        if (
          !dir.isDirectory() ||
          !/^[a-p]{32}$/.test(dir.name) ||
          disabled.some((d) => d.id === dir.name)
        )
          continue
        await loadAllExtensions(ses, join(extensionsPath, dir.name))
      }
    })
    .catch((e) => {
      console.error('Chrome Web Store unavailable', e)
      const target = owner()
      if (target) send(target, 'toast', 'Chrome Web Store access is unavailable.')
    })
  const local = library
    .get<string[]>('extensions-' + profileId, [])
    .filter((path) => !storeExtension(ses, path) && !disabled.some((item) => item.path === path))
    .map((dir) =>
      ses.extensions.loadExtension(dir).catch(() => {
        const target = owner()
        if (target) send(target, 'toast', 'An unpacked extension could not be loaded.')
      }),
    )
  ready.set(
    ses,
    Promise.all([task, ...local]).then(() => {
      for (const ext of ses.extensions.getAllExtensions()) extensionLoaded(ses, ext, 'startup')
      reconcileSearch(ctx, profileId, ses)
      updates.schedule(30000)
      if (ctx.shared.data.profiles.some((p) => p.id === profileId && p.useExtensionBlocker))
        restoreContentBlocker(ctx, profileId, ses.extensions.getAllExtensions())
    }),
  )
}

export async function installed(ses: Session) {
  await ready.get(ses)
  // Compile any packaged rules before the first restored tab starts loading.
  await initialRequestRules(ses)
}

export function storeExtension(ses: Session, path: string) {
  return storeRootFor(ses, path) !== undefined
}

export function disabledExtensions(ctx: WindowContext, profileId: string) {
  return ctx.library
    .get<ExtensionInfo[]>('disabled-extensions-' + profileId, [])
    .filter(
      (item) =>
        item.disabled === true &&
        /^[a-p]{32}$/.test(item.id) &&
        typeof item.path === 'string' &&
        isAbsolute(item.path),
    )
}

// A fresh managed package is staged disabled if Arc withheld site
// permissions. Only approve the exact copy in the original Profile.
// This note survives a restart and does not depend on retaining a receipt.
const reviewingSites = new WeakSet<Session>()
export async function reviewExtensionSites(
  ctx: WindowContext,
  profileId: string,
  ses: Session,
  inactive: ExtensionInfo,
) {
  const { id, path, version } = inactive
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  const current = () => {
    if (
      ctx.window.isDestroyed() ||
      !ctx.window.isFocused() ||
      ses.extensions.getExtension(id) ||
      !ctx.store.data.profiles.some((p) => p.id === profileId && p.name === profile?.name)
    )
      return false
    const saved = disabledExtensions(ctx, profileId).find((e) => e.id === id)
    return (
      !!saved?.limitedSites && saved.pendingInstall && saved.path === path && saved.version === version
    )
  }
  if (!profile || !current() || !storeExtension(ses, path) || reviewingSites.has(ses)) return false
  const access = reviewAccess(inactive.permissions, inactive.hosts)
  if (access === undefined) throw Error('Review this extension in Manage Extensions.')
  reviewingSites.add(ses)
  try {
    const answer = await askSheet(ctx, {
      id: uid(),
      kind: 'extensionReview',
      action: 'enable',
      name: extensionLabel(inactive.name),
      profile: extensionLabel(profile.name),
      extensionId: id,
      version: extensionLabel(version),
      access,
      limitedSites: true,
      siteLimits: inactive.siteLimits,
      nativeMessaging: inactive.nativeMessaging,
    })
    return answer === 'accept' && current()
  } finally {
    reviewingSites.delete(ses)
  }
}

export async function enableExtension(ses: Session, inactive: ExtensionInfo) {
  const api = ses.extensions
  const { path, id } = inactive
  const changed = Error('The extension at this location has changed. Remove it and add it again.')
  // Every store package carries its identity in the manifest. Check this
  // before letting a replacement package start its background worker.
  const raw = await readFile(join(path, 'manifest.json'), 'utf8')
  let manifest
  try {
    manifest = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    // Unpacked developer folders can contain comments in their manifests.
  }
  if (inactive.limitedSites) {
    if (!manifest || manifest.version !== inactive.version) throw changed
    const { permissions, hosts } = manifestAccess(manifest)
    if (
      JSON.stringify(permissions) !== JSON.stringify(inactive.permissions) ||
      JSON.stringify(hosts) !== JSON.stringify(inactive.hosts)
    )
      throw changed
  }
  const key = manifest?.key
  if (typeof key === 'string') {
    const computed = createHash('sha256')
      .update(key, 'base64')
      .digest('hex')
      .slice(0, 32)
      .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
    if (computed !== id) throw changed
  } else if (storeExtension(ses, path)) throw changed
  const loaded = await api.loadExtension(path)
  if (loaded.id !== id) {
    api.removeExtension(loaded.id)
    throw changed
  }
  await awaitExtensionActivation(ses, loaded)
  return loaded
}

export async function removeExtension(ses: Session, id: string, disabled?: ExtensionInfo) {
  const ext = ses.extensions.getExtension(id) ?? disabled
  if (!ext || ext.id !== id || !/^[a-p]{32}$/.test(id)) return
  if (storeExtension(ses, ext.path))
    await uninstallExtension(id, { session: ses, extensionsPath: extensionPath(ses) })
  else if (!disabled) ses.extensions.removeExtension(id)
  resources(ses)?.forget(id)
}

export function trackGuest(ctx: WindowContext, guest: WebContents, pageId: string, profileId: string) {
  if (ctx.options.mode === 'incognito') return
  const host = ElectronChromeExtensions.fromSession(guest.session)
  if (!host) return
  registerExtensionTab(ctx, guest, pageId, profileId, () =>
    browserSelection(guest, () => host.addTab(guest, ctx.window)),
  )
  // ElectronChromeExtensions drops destroyed tabs through its own listener.
}

export function selectGuest(guest: WebContents) {
  browserSelection(guest, () => ElectronChromeExtensions.fromSession(guest.session)?.selectTab(guest))
}

export function extensionMenu(guest: WebContents, params: Electron.ContextMenuParams) {
  return extensionPageMenus(guest, params)
}
