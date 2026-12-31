import { askApplication } from './browserQuestions'
import { siteRequests } from './siteRequests'
import { setRtcPolicy } from './rtcPolicy'
import { extensionFavicons } from './extensionFavicon'
import { optionalPermissions } from './extensionPermissions'
import { commandScopes } from './extensionScope'
import { networkLanguages } from '../shared/webLanguages'
import { browserAgent } from './browserInfo'
import { noteCallPermission } from './documentPicture'
import { notePlayerRequest } from './player'
import { knownBlocker } from '../shared/contentBlocking'
import { canRequestDevice, refreshDevices, setupDevices } from './deviceChooser'
import { isDeviceType } from '../shared/devices'
import { storeUpdates } from './extensionSchedule'
import { forgetExtensionMenus } from './extensionPageMenus'
import { extensionBookmarks } from './extensionBookmarks'
import { extensionReadingList } from './extensionReadingList'
import { contentControls, extensionBlock } from './extensionLimits'
import { ruleCount } from '../shared/extensionContent'
import { extensionFonts } from './extensionFonts'
import { extensionPrivacy } from './extensionPrivacy'
import { extensionNotifications } from './extensionNotifications'
import { extensionHistory } from './extensionHistory'
import { panelController } from './extensionPanels'
import { showOptions } from './extensionOptions'
import { optionsURL } from './extensionDocuments'
import { extensionWindow } from './extensionWindow'
import { app, dialog, session, shell, type Session, type WebContents } from 'electron'
import { managementChange } from './extensionManagement'
import { disabledEntry } from './extensionListing'
import { extensionLoaded, extensionRemoved } from './extensionLifecycle'
import { forgetKeyword } from './extensionOmnibox'
import { enabledExtensions } from './extensionIndex'
import { produceWithPatches } from 'immer'
import { extensionPageRules } from './extensionPageRules'
import { forgetRequestRules } from './netRules/controller'
import { changeExtensionPin, restoreContentBlocker } from './extensionPreferences'
import { reconcileSearch, reviewSearch, revokeSearch } from './extensionSearch'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  checkSiteGrants,
  secureControlOrigin,
  permissionKeys,
  promptPermission,
  setGrant,
} from '../shared/permissions'
import { notePermissionChanges } from '../shared/siteActivity'
import { watchPullCreation } from './pullCreation'
import { listenForDownloads } from './downloads'
import { multipleFiles } from './automaticDownloads'
import {
  installed,
  startExtensions,
  storeExtension,
  enableExtension,
  reviewExtensionSites,
  removeExtension,
  disabledExtensions,
} from './extensions'
import { installBlocker } from './filters'
import { fromGuest, partition, broadcast, type WindowContext } from './windows'
import { askPermission, refreshQuestions } from './permissionPrompts'
import { quietRequest } from './quietRequests'
import { webURL } from '../shared/urls'
import type { ID } from '../shared/types'
import type { ExtensionInfo, PermissionRequest, Requests } from '../shared/bridge'

const initialized = new WeakSet<Session>()
const permissionNames: Record<string, string> = {
  [multipleFiles]: 'download multiple files',
  sensors: 'use motion sensors',
  'background-sync': 'sync in the background',
  notifications: 'send notifications',
  geolocation: 'know your location',
  'geolocation-approximate': 'know your approximate location',
  media: 'access your camera, microphone',
  'media:audio': 'access your microphone',
  'media:video': 'access your camera',
  'clipboard-read': 'read your clipboard',
  pointerLock: 'lock your pointer',
  keyboardLock: 'override your keyboard input',
  'local-fonts': 'use installed fonts',
  'idle-detection': 'know when you’re using this device',
  'window-management': 'manage windows on all your displays',
  'local-network': 'connect to devices on your network',
  'local-network-access': 'connect to devices on your network and apps on this device',
  'loopback-network': 'connect to local apps',
  'persistent-storage': 'store data on this device',
  'screen-wake-lock': 'keep the screen awake',
  midi: 'access your MIDI devices',
}
const implicit = new Set(['fullscreen', 'clipboard-sanitized-write', 'mediaKeySystem'])

export function refreshPermissions(ctx: WindowContext) {
  refreshDevices(ctx)
  refreshQuestions(ctx)
}

function policy(
  ses: Session,
  store: WindowContext['store'],
  profileId: ID,
  origin: string,
  keys: string[],
) {
  if (keys.some((key) => extensionBlock(ses, origin, key)))
    return { denied: true, allowed: false, unanswered: [] }
  const p = store.data.profiles.find((p) => p.id === profileId)
  return checkSiteGrants(p, origin, keys)
}

type Application = NonNullable<PermissionRequest['application']> & { name: string; valid: () => boolean }

export function requestSitePermission(
  owner: WindowContext,
  profileId: ID,
  guest: WebContents,
  origin: string,
  keys: string[],
  callback: (allow: boolean) => void,
  app?: Application,
) {
  const store = app ? owner.store : owner.shared
  const ses = guest.session
  const { denied, allowed, unanswered } = policy(ses, store, profileId, origin, keys)
  if (denied || (app && !app.valid())) return callback(false)
  if (allowed && (!app || app.remember)) return callback(true)
  const key = app ? keys[0] : promptPermission(unanswered)
  askPermission(
    owner,
    guest,
    {
      permission: key,
      label: app?.name ?? permissionNames[key],
      quiet:
        !app &&
        quietRequest(
          ses,
          store.data.profiles.find((p) => p.id === profileId),
          key,
        ),
      application: app && { scheme: app.scheme, remember: app.remember },
      origin,
    },
    (allow, save) => {
      if (!allow && !save) return callback(false)
      const now = policy(ses, store, profileId, origin, keys)
      if (now.denied || (app && !app.valid()) || !store.data.profiles.some((p) => p.id === profileId))
        return callback(false)
      if (save && (!app || (allow && app.remember))) {
        const [, changes] = produceWithPatches(owner.store.data, (data) => {
          const profile = data.profiles.find((p) => p.id === profileId)!
          const site = (profile.sites[origin] ??= {})
          const before = { ...site.permissions }
          const grants = (site.permissions ??= {})
          for (const k of unanswered)
            if (now.unanswered.includes(k)) setGrant(grants, k, allow ? 'allow' : 'deny')
          notePermissionChanges(site, before, Date.now(), profile.removeUnusedPermissions)
        })
        if (changes.length && !owner.store.commit(owner.store.revision, changes)) {
          broadcast(owner.store, 'patch', { revision: owner.store.revision, patches: changes })
          refreshPermissions(owner)
        }
      }
      callback(allow)
    },
    () => {
      const { allowed, denied } = policy(ses, store, profileId, origin, keys)
      // A settings change alone must never launch an application.
      if (denied || (allowed && !app)) return allowed && webURL(guest.getURL())?.origin === origin
      return
    },
  )
}

function setupPermissions(ses: Session, ctx: WindowContext, profileId: ID) {
  setupDevices(ses, ctx, profileId)
  ses.setPermissionCheckHandler((guest, permission, requestingOrigin, details) => {
    const origin = webURL(requestingOrigin)?.origin
    if (!origin || (guest && origin !== webURL(guest.getURL())?.origin)) return false
    if (isDeviceType(permission)) return canRequestDevice(guest, origin, permission, details)
    if (permission === 'display-capture') return false
    if (
      (permission === 'keyboardLock' || permission === 'automatic-fullscreen') &&
      (!guest || !details.isMainFrame || !secureControlOrigin(origin))
    )
      return false
    if (implicit.has(permission)) return true
    return policy(
      ses,
      ctx.shared,
      profileId,
      origin,
      permissionKeys(permission, details.mediaType ? [details.mediaType] : undefined),
    ).allowed
  })
  ses.setPermissionRequestHandler((guest, permission, callback, details) => {
    const owner = fromGuest(guest)
    const origin = webURL(details.requestingUrl)?.origin
    if (!owner || !origin || origin !== webURL(guest.getURL())?.origin) return callback(false)
    if (isDeviceType(permission)) return callback(canRequestDevice(guest, origin, permission, details))
    if (permission === 'display-capture') return callback(false)
    // Automatic full screen can only be allowed through site settings.
    // The separate fullscreen permission covers a normal user gesture.
    if (permission === 'automatic-fullscreen' || permission === 'keyboardLock') {
      if (!details.isMainFrame || !secureControlOrigin(origin)) return callback(false)
      if (permission === 'automatic-fullscreen')
        return callback(policy(ses, owner.shared, profileId, origin, [permission]).allowed)
    }
    if (permission === 'fullscreen') notePlayerRequest(owner, guest)
    if (implicit.has(permission)) return callback(true)
    const keys = permissionKeys(permission, 'mediaTypes' in details ? details.mediaTypes : undefined)
    if (keys.some((k) => !Object.hasOwn(permissionNames, k))) return callback(false)
    requestSitePermission(owner, profileId, guest, origin, keys, (allow) => {
      if (allow && permission === 'media') noteCallPermission(guest)
      callback(allow)
    })
  })
  // This must stay denied in the website session. The same permission
  // would also allow legacy desktop constraints to skip the system chooser.
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}))
}

// Apply edits to the next HTTP request without reloading open forms or
// starting extensions for a Profile that has no running session.
export function refreshLanguages(ctx: WindowContext, index: number) {
  const profile = ctx.store.data.profiles[index]
  if (!profile || ctx.options.mode !== 'browser') return
  const ses = session.fromPartition(partition(profile.id, false))
  if (initialized.has(ses))
    ses.setUserAgent(ses.getUserAgent(), networkLanguages(profile.webLanguages) ?? app.getLocale())
}

export function refreshSiteRequests(ctx: WindowContext, index: number) {
  const profile = ctx.store.data.profiles[index]
  if (!profile) return
  const ses = session.fromPartition(partition(profile.id, ctx.options.mode === 'incognito'))
  if (initialized.has(ses)) {
    const privacy = extensionPrivacy(ses)
    siteRequests(ses, profile, privacy?.restricted)
    setRtcPolicy(ses, privacy?.rtc().value ?? profile.rtcPolicy)
  }
}

export function refreshSpelling(ctx: WindowContext, index: number) {
  const profile = ctx.store.data.profiles[index]
  if (!profile) return
  const ses = session.fromPartition(partition(profile.id, ctx.options.mode === 'incognito'))
  if (initialized.has(ses))
    ses.setSpellCheckerEnabled(profile.spellcheck ?? ctx.store.data.settings.spellcheck)
}

export function profileSession(ctx: WindowContext, profileId: ID): Session {
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (!profile) throw Error('Unknown profile')
  const isPrivate = ctx.options.mode === 'incognito'
  const ses = session.fromPartition(partition(profileId, isPrivate))
  if (!initialized.has(ses)) {
    initialized.add(ses)
    const agent = browserAgent(ses.getUserAgent())
    const languages = networkLanguages(profile.webLanguages, isPrivate)
    if (languages) ses.setUserAgent(agent, languages)
    else ses.setUserAgent(agent)
    ses.setSpellCheckerEnabled(profile.spellcheck ?? ctx.store.data.settings.spellcheck)
    siteRequests(ses, profile)
    setRtcPolicy(ses, profile.rtcPolicy)
    setupPermissions(ses, ctx, profileId)
    listenForDownloads(ses, profileId, (owner, guest, origin, answer) =>
      requestSitePermission(owner, profileId, guest, origin, [multipleFiles], answer),
    )
    const favicon = isPrivate ? undefined : extensionFavicons(ses, ctx.library, profileId)
    installBlocker(ses, ctx.shared, profileId, favicon)
    if (!isPrivate) {
      watchPullCreation(ses, profileId)
      startExtensions(ctx, ses, profileId)
    }
  }
  return ses
}

export function profileForSession(ctx: WindowContext, ses: Session) {
  return ctx.store.data.profiles.find(
    (p) => session.fromPartition(partition(p.id, ctx.options.mode === 'incognito')) === ses,
  )
}

export function siteRestrictions(
  ctx: WindowContext,
  { profileId, origin }: Requests['siteRestrictions'][0],
) {
  if (
    ctx.options.mode === 'incognito' ||
    !ctx.store.data.profiles.some((p) => p.id === profileId) ||
    webURL(origin)?.origin !== origin
  )
    return {}
  const ses = session.fromPartition(partition(profileId, false))
  return contentControls.get(ses)?.owners(origin) ?? {}
}

export async function extensions(
  ctx: WindowContext,
  args: Requests['extensions'][0],
): Promise<ExtensionInfo[]> {
  const { profileId, id } = args
  let { op } = args
  if (ctx.options.mode === 'incognito') return []
  // Visiting General shouldn't launch extension workers for dormant Profiles.
  if (
    (op === 'activeBlockers' || op === 'suggestionBlockers') &&
    !initialized.has(session.fromPartition(partition(profileId, false)))
  )
    return []
  const ses = profileSession(ctx, profileId)
  await installed(ses)
  const api = ses.extensions
  let replacement: Awaited<ReturnType<typeof reviewSearch>>
  if (op === 'replaceSearch') {
    if (!args.replacement || !id) throw Error('Choose a search engine.')
    replacement = await reviewSearch(ctx, profileId, ses, id, args.replacement)
    op = replacement ? 'disable' : 'list'
  }
  if (op === 'commandScope') {
    const commands = commandScopes(ses)
    if (!commands || !id || !args.scope) throw Error('Choose an active extension shortcut.')
    await commands.change(ctx, id, args.scope)
  }
  if (op === 'grantSearch' && id) await reviewSearch(ctx, profileId, ses, id)
  if (op === 'revokeSearch' && id) revokeSearch(ctx, profileId, id)
  const disabledKey = 'disabled-extensions-' + profileId
  const updates = storeUpdates(ses)
  if (id && (op === 'remove' || op === 'disable')) await updates.stop(id)
  const inactive = id && disabledExtensions(ctx, profileId).find((item) => item.id === id)
  function forgetDisabled(id: string) {
    const list = disabledExtensions(ctx, profileId)
    if (!list.some((item) => item.id === id)) return
    ctx.library.put(
      disabledKey,
      list.filter((item) => item.id !== id),
    )
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (op === 'revokeOptional' && id) optionalPermissions(ses)?.revoke(id, args.permission)
  if (op === 'grantNotifications' || op === 'revokeNotifications') {
    const controls = extensionNotifications(ses)
    if (!id || !controls) throw Error('Extension notifications are unavailable.')
    controls.change(id, op === 'grantNotifications')
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (
    op === 'grantPrivacy' ||
    op === 'revokePrivacy' ||
    op === 'grantRtcPrivacy' ||
    op === 'grantFillPrivacy' ||
    op === 'grantReferrerPrivacy' ||
    op === 'grantDoNotTrackPrivacy' ||
    op === 'grantTranslationPrivacy'
  ) {
    const privacy = extensionPrivacy(ses)
    if (!id || !privacy) throw Error('Extension privacy settings are unavailable.')
    if (op === 'revokePrivacy') optionalPermissions(ses)?.revoke(id, 'privacy')
    privacy.change(id, op)
  }
  if (op === 'grantFontSettings' || op === 'revokeFontSettings') {
    const fonts = extensionFonts(ses)
    if (!id || !fonts) throw Error('Extension font settings are unavailable.')
    if (op === 'revokeFontSettings') optionalPermissions(ses)?.revoke(id, 'fontSettings')
    fonts.change(id, op === 'grantFontSettings')
  }
  if (op === 'grantSiteRules' || op === 'revokeSiteRules') {
    const controls = contentControls.get(ses)
    if (!id || !controls) throw Error('Site restrictions are unavailable.')
    if (op === 'revokeSiteRules') optionalPermissions(ses)?.revoke(id, 'contentSettings')
    controls.change(id, op === 'grantSiteRules')
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (
    op === 'grantBookmarks' ||
    op === 'revokeBookmarks' ||
    op === 'grantBookmarkEdits' ||
    op === 'revokeBookmarkEdits'
  ) {
    const access = extensionBookmarks(ses)
    if (!id || !access) throw Error('Choose an extension.')
    access.change(
      id,
      op === 'revokeBookmarks'
        ? 'off'
        : op === 'grantBookmarkEdits'
          ? 'write'
          : op === 'revokeBookmarkEdits'
            ? 'limit'
            : 'read',
    )
    extensionPageRules(ses)?.bookmarks()
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (
    op === 'grantReadingList' ||
    op === 'revokeReadingList' ||
    op === 'grantReadingEdits' ||
    op === 'revokeReadingEdits'
  ) {
    const access = extensionReadingList(ses)
    if (!id || !access) throw Error('Choose an extension.')
    access.change(
      id,
      op === 'revokeReadingList'
        ? 'off'
        : op === 'grantReadingEdits'
          ? 'write'
          : op === 'revokeReadingEdits'
            ? 'limit'
            : 'read',
    )
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (
    op === 'grantHistory' ||
    op === 'revokeHistory' ||
    op === 'grantSessions' ||
    op === 'revokeSessions' ||
    op === 'grantTopSites' ||
    op === 'revokeTopSites'
  ) {
    const access = extensionHistory(ses)
    if (!id || !access) throw Error('Choose an extension.')
    if (op === 'grantTopSites' || op === 'revokeTopSites')
      access.change(id, op === 'grantTopSites', 'topSites')
    else if (op === 'grantSessions' || op === 'revokeSessions')
      access.change(id, op === 'grantSessions', 'sessions')
    else access.change(id, op === 'grantHistory')
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  if (op === 'enableUpdates' || op === 'disableUpdates' || op === 'checkUpdate') {
    if (!id) throw Error('Choose an extension.')
    if (op === 'checkUpdate') await updates.manual(ctx, id)
    else await updates.automatic(ctx, id, op === 'enableUpdates')
  }
  if (op === 'update') {
    // Match the developer command: reload unpacked extensions from their
    // folders, then check the store only for enabled managed packages.
    let failed = false
    for (const ext of await enabledExtensions(ses)) {
      if (storeExtension(ses, ext.path)) continue
      try {
        await extensions(ctx, { profileId, id: ext.id, op: 'reload' })
      } catch {
        failed = true
      }
    }
    await updates.manual(ctx)
    if (failed) throw Error('An unpacked extension needs attention.')
  }
  if (op === 'add') {
    const { filePaths, canceled } = await dialog.showOpenDialog(ctx.window, {
      title: 'Load unpacked extension',
      properties: ['openDirectory'],
    })
    if (!canceled && filePaths[0]) {
      const { response } = await askApplication(ctx.window, {
        type: 'warning',
        message: 'Load this extension?',
        detail: 'Extensions can read and change pages in this profile. Only load a folder you trust.',
        buttons: ['Cancel', 'Load Extension'],
        cancelId: 0,
        defaultId: 0,
      })
      if (response === 1) {
        const old = new Set(
          [...api.getAllExtensions(), ...disabledExtensions(ctx, profileId)].map((e) => e.id),
        )
        const ext = await api.loadExtension(filePaths[0])
        const disabled = disabledExtensions(ctx, profileId).find((item) => item.id === ext.id)
        forgetDisabled(ext.id)
        extensionLoaded(
          ses,
          ext,
          !old.has(ext.id) || disabled?.pendingInstall ? 'install' : 'enable',
          disabled?.version,
        )
        if (!old.has(ext.id)) changeExtensionPin(ctx, profileId, ext.id, true)
      }
    }
  }
  if (op === 'reveal' && id) {
    const ext = api.getExtension(id) ?? inactive
    if (ext && !storeExtension(ses, ext.path)) shell.showItemInFolder(join(ext.path, 'manifest.json'))
  }
  if ((op === 'disable' || op === 'reload') && id && !inactive) {
    const ext = (await enabledExtensions(ses)).find((item) => item.id === id)
    const loaded = api.getExtension(id)
    if (ext && loaded) {
      if (op === 'reload' && storeExtension(ses, ext.path))
        throw Error('Only developer folders can be reloaded.')
      replacement?.check()
      const previous = disabledExtensions(ctx, profileId)
      ctx.library.put(disabledKey, [...previous, disabledEntry(ext, loaded.manifest)])
      try {
        api.removeExtension(id)
      } catch (e) {
        ctx.library.put(disabledKey, previous)
        throw e
      }
      try {
        replacement?.apply()
        if (op === 'reload') {
          // If the edited manifest is invalid, retain a disabled row. The
          // developer can repair the files and retry without losing the pin.
          const next = await enableExtension(ses, ext)
          forgetDisabled(id)
          extensionLoaded(ses, next, 'reload', ext.version)
        }
      } finally {
        reconcileSearch(ctx, profileId, ses)
      }
    }
  }
  if (
    op === 'enable' &&
    id &&
    inactive &&
    (!inactive.limitedSites || (await reviewExtensionSites(ctx, profileId, ses, inactive)))
  ) {
    const next = await enableExtension(ses, inactive)
    forgetDisabled(id)
    extensionLoaded(ses, next, inactive.pendingInstall ? 'install' : 'enable', inactive.version)
    updates.schedule()
  }
  if (op === 'remove' && id) {
    const wasInstalled = !!inactive || !!api.getExtension(id)
    await removeExtension(ses, id, inactive || undefined)
    forgetDisabled(id)
    updates.forget(ctx, id)
    if (!api.getExtension(id)) {
      reconcileSearch(ctx, profileId, ses)
      changeExtensionPin(ctx, profileId, id, false)
      commandScopes(ses)?.forget(id)
      panelController(ses)?.forget(id)
      extensionNotifications(ses)?.forget(id)
      optionalPermissions(ses)?.revoke(id)
      const limitedKey = 'extension-site-limits-' + profileId
      const limited = ctx.library.get<string[]>(limitedKey, [])
      if (wasInstalled && Array.isArray(limited) && limited.includes(id))
        ctx.library.put(
          limitedKey,
          limited.filter((item) => item !== id),
        )
      extensionHistory(ses)?.change(id, false)
      extensionHistory(ses)?.change(id, false, 'topSites')
      extensionHistory(ses)?.change(id, false, 'sessions')
      extensionBookmarks(ses)?.change(id, 'off')
      extensionReadingList(ses)?.change(id, 'off')
      forgetKeyword(ses, id)
      extensionRemoved(ses, id)
      if (wasInstalled) managementChange(ses, 'onUninstalled', id)
      contentControls.get(ses)?.change(id, false)
      extensionFonts(ses)?.change(id, false)
      extensionPrivacy(ses)?.change(id, 'revokePrivacy')
      forgetExtensionMenus(ses, id)
      forgetRequestRules(ses, id)
      extensionPageRules(ses)?.forget(id)
    }
  }
  const all = await enabledExtensions(ses)
  function blocksSuggestions(ext: (typeof all)[number]) {
    const privacy = ext.permissions?.includes('privacy')
      ? extensionPrivacy(ses)?.read(ext)
      : optionalPermissions(ses)?.privacy(ext)
    return privacy?.values.searchSuggestEnabled === false
  }
  if (op === 'activeBlockers' || op === 'suggestionBlockers')
    return all
      .filter(op === 'activeBlockers' ? knownBlocker : (ext) => blocksSuggestions(ext))
      .map(({ id, name, version, path }) => ({ id, name, version, path }))
  restoreContentBlocker(ctx, profileId, all)
  if (op === 'add' || op === 'remove' || op === 'enable' || op === 'disable')
    ctx.library.put(
      'extensions-' + profileId,
      all.filter((ext) => !storeExtension(ses, ext.path)).map((ext) => ext.path),
    )
  if (op === 'setupOptions') {
    // A switch receipt can be reviewing a different Profile from the
    // selected Space. Keep the receipt in place and the settings document
    // in the destination's session, even for an options_page tab.
    const ext = id && api.getExtension(id)
    const page = ext && optionsURL(ses, ext.id)
    if (!ext || !page || !storeExtension(ses, ext.path)) throw Error('Extension options unavailable.')
    await extensionWindow(ctx, ses, { id: ext.id, name: ext.name, options: page.href }, args)
  }
  if (op === 'open' || op === 'options') {
    const ext = all.find((e) => e.id === id)
    if (ext && op === 'options') await showOptions(ses, ext.id, ctx)
    else if (ext) await extensionWindow(ctx, ses, ext, args)
  }
  const optional = optionalPermissions(ses)
  const rtcOwner = args.manager ? extensionPrivacy(ses)?.rtc().owner : undefined
  if (args.manager)
    return [
      ...all,
      ...disabledExtensions(ctx, profileId).filter((item) => !all.some((entry) => entry.id === item.id)),
    ]
      .map((ext) => {
        const unpacked = !storeExtension(ses, ext.path)
        const declaredPrivacy = ext.permissions?.includes('privacy')
        const privacy = declaredPrivacy
          ? extensionPrivacy(ses)?.read(ext)
          : optional?.privacy(ext, ext.disabled)
        const privacySettings = privacy?.values
        const declaredFonts = ext.permissions?.includes('fontSettings')
        const declaredRules = ext.permissions?.includes('contentSettings')
        const optionalRules = optional?.siteRules(ext, ext.disabled)
        const restrictions = declaredRules
          ? contentControls.get(ses)?.read(ext)
          : optionalRules && ruleCount(optionalRules)
        const declaredReading = ext.permissions?.includes('readingList')
        const readingGrant = declaredReading
          ? extensionReadingList(ses)?.read(ext)
          : optional?.collection(ext, 'readingList', ext.disabled)
        const declaredBookmarks = ext.permissions?.includes('bookmarks')
        const bookmarkGrant = declaredBookmarks
          ? extensionBookmarks(ses)?.read(ext)
          : optional?.collection(ext, 'bookmarks', ext.disabled)
        const granted = optional?.read(ext, ext.disabled)
        const optionalFonts = optional?.fonts(ext, ext.disabled)
        const fontSettingCount = declaredFonts
          ? extensionFonts(ses)?.read(ext)
          : optionalFonts && Object.keys(optionalFonts.values).length
        const historyAccess = ext.permissions?.includes('history')
          ? extensionHistory(ses)?.allowed(ext.id, ext.path)
          : granted?.includes('history') || undefined
        const sessionsAccess = ext.permissions?.includes('sessions')
          ? extensionHistory(ses)?.allowed(ext.id, ext.path, 'sessions')
          : granted?.includes('sessions') || undefined
        const topSitesAccess = ext.permissions?.includes('topSites')
          ? extensionHistory(ses)?.allowed(ext.id, ext.path, 'topSites')
          : granted?.includes('topSites') || undefined
        return {
          ...ext,
          unpacked,
          globalCommands: commandScopes(ses)?.names(ext.id),
          historyAccess,
          topSitesAccess,
          notificationAccess:
            ext.permissions?.includes('notifications') || granted?.includes('notifications')
              ? extensionNotifications(ses)?.enabled(ext.id)
              : undefined,
          sessionsAccess,
          privacyAccess: declaredPrivacy || privacySettings ? privacySettings !== undefined : undefined,
          privacySettings,
          privacyRestrictions:
            privacySettings && !ext.disabled ? extensionPrivacy(ses)?.restrictedBy(ext.id) : undefined,
          privacyReview: privacy && !privacy.searchControl ? true : undefined,
          rtcReview: privacy && !privacy.rtcControl ? true : undefined,
          fillReview: privacy && !privacy.fillControl ? true : undefined,
          doNotTrackReview: privacy && !privacy.doNotTrackControl ? true : undefined,
          referrerReview: privacy && !privacy.referrerControl ? true : undefined,
          translationReview: privacy && !privacy.translationControl ? true : undefined,
          rtcController: rtcOwner === ext.id ? true : undefined,
          fontSettingsAccess:
            declaredFonts || optionalFonts ? fontSettingCount !== undefined : undefined,
          fontSettingCount,
          siteRulesAccess: declaredRules || optionalRules ? restrictions !== undefined : undefined,
          siteRuleCount: restrictions,
          optionalPermissions: granted,
          readingListAccess: declaredReading || readingGrant ? !!readingGrant : undefined,
          readingListEdit: declaredReading || readingGrant ? !!readingGrant?.edit : undefined,
          bookmarksAccess: declaredBookmarks || bookmarkGrant ? !!bookmarkGrant : undefined,
          bookmarksEdit: declaredBookmarks || bookmarkGrant ? !!bookmarkGrant?.edit : undefined,
          updates: unpacked ? undefined : updates.status(ext.id),
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  // Site Control, pinned icons and the Command Bar all use the live list.
  // Read grants at dispatch time without changing the cached manifest.
  const suppressSuggestions = extensionPrivacy(ses)?.restricted('searchSuggestEnabled')
  return all.map((ext) => {
    const granted = optional?.read(ext)
    if (suppressSuggestions && blocksSuggestions(ext))
      return { ...ext, optionalPermissions: granted, privacySettings: { searchSuggestEnabled: false } }
    return granted?.length ? { ...ext, optionalPermissions: granted } : ext
  })
}

export async function extensionSize(
  ctx: WindowContext,
  { profileId, id }: Requests['extensionSize'][0],
) {
  const items = await extensions(ctx, { profileId, op: 'list', manager: true })
  const item = items.find((item) => item.id === id)
  if (!item) throw Error('Extension unavailable.')
  // The shell passes an installed ID, never a filesystem path. Stay inside
  // the package even for an unpacked extension with directory symlinks.
  const queue = [item.path]
  let bytes = 0
  let inspected = 0
  while (queue.length) {
    const dir = queue.pop()!
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (++inspected > 50000) throw Error('Extension directory too large.')
      const path = join(dir, file.name)
      if (file.isDirectory()) queue.push(path)
      else if (file.isFile()) bytes += (await lstat(path)).size
    }
  }
  return bytes
}
