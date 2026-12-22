import { noteCallPermission } from './documentPicture'
import { knownBlocker } from '../shared/contentBlocking'
import { canRequestDevice, refreshDevices, setupDevices } from './deviceChooser'
import { isDeviceType } from '../shared/devices'
import { storeUpdates } from './extensionSchedule'
import { extensionWindow } from './extensionWindow'
import { dialog, session, shell, type Session, type WebContents } from 'electron'
import { enabledExtensions } from './extensionIndex'
import { produceWithPatches } from 'immer'
import { changeExtensionPin, restoreContentBlocker } from './extensionPreferences'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { checkGrants, permissionKeys, setGrant } from '../shared/permissions'
import { listenForDownloads } from './downloads'
import {
  installed,
  startExtensions,
  storeExtension,
  enableExtension,
  removeExtension,
  disabledExtensions,
} from './extensions'
import { installBlocker } from './filters'
import { fromGuest, partition, send, broadcast, whenMoved, type WindowContext } from './windows'
import { uid } from '../shared/workspace'
import { webURL } from '../shared/urls'
import type { ID } from '../shared/types'
import type { PermissionRequest, Requests } from '../shared/bridge'

const initialized = new WeakSet<Session>()
const pending = new Map<
  string,
  {
    guest: WebContents
    origin: string
    app: boolean
    finish: (allow: boolean, save?: boolean) => void
    refresh: () => void
  }
>()
const permissionNames: Record<string, string> = {
  sensors: 'use motion sensors',
  'background-sync': 'sync in the background',
  notifications: 'send notifications',
  geolocation: 'know your location',
  'geolocation-approximate': 'know your approximate location',
  media: 'access your microphone and camera',
  'media:audio': 'access your microphone',
  'media:video': 'access your camera',
  'clipboard-read': 'read your clipboard',
  pointerLock: 'lock your pointer',
  'local-fonts': 'use installed fonts',
  'local-network': 'connect to devices on your network',
  'local-network-access': 'connect to devices on your network',
  'loopback-network': 'connect to local apps',
  'persistent-storage': 'store data on this device',
  'screen-wake-lock': 'keep the screen awake',
  midi: 'access your MIDI devices',
}
const implicit = new Set(['fullscreen', 'clipboard-sanitized-write', 'mediaKeySystem'])

export function refreshPermissions(ctx: WindowContext) {
  refreshDevices(ctx)
  for (const entry of pending.values()) {
    if (fromGuest(entry.guest)?.shared === ctx.shared) entry.refresh()
  }
}

export function answerPermission(ctx: WindowContext, { id, allow, save }: Requests['permission'][0]) {
  const request = pending.get(id)
  if (!request || request.guest.isDestroyed() || fromGuest(request.guest) !== ctx) return
  if (!ctx.window.isFocused() || webURL(request.guest.getURL())?.origin !== request.origin)
    return request.finish(false)
  request.finish(allow, save)
}

function policy(store: WindowContext['store'], profileId: ID, origin: string, keys: string[]) {
  const p = store.data.profiles.find((p) => p.id === profileId)
  return checkGrants(p?.sites[origin]?.permissions, keys, p?.blockedPermissions)
}

export function cancelAppLink(guest: WebContents) {
  for (const item of pending.values()) if (item.app && item.guest === guest) item.finish(false)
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
  const { denied, allowed, unanswered } = policy(store, profileId, origin, keys)
  if (denied || (app && !app.valid())) return callback(false)
  if (allowed && (!app || app.remember)) return callback(true)
  // Bound a misbehaving page to a handful of outstanding prompts.
  if ([...pending.values()].filter((p) => p.guest === guest).length >= 5) return callback(false)
  const key = app ? keys[0] : unanswered.length > 1 ? 'media' : unanswered[0]
  const id = uid()
  const finish = (allow: boolean, save = false) => {
    if (!pending.delete(id)) return
    clearTimeout(timeout)
    unregister()
    guest.off('destroyed', cancel)
    guest.off('did-start-navigation', navigating)
    if (!owner.window.isDestroyed()) send(owner, 'permissionClosed', id)
    if (guest.isDestroyed() || owner.window.isDestroyed() || fromGuest(guest) !== owner)
      return callback(false)
    const now = policy(store, profileId, origin, keys)
    if (now.denied || (app && !app.valid()) || !store.data.profiles.some((p) => p.id === profileId))
      return callback(false)
    if (save && (!app || (allow && app.remember))) {
      const [, changes] = produceWithPatches(owner.store.data, (data) => {
        const profile = data.profiles.find((p) => p.id === profileId)!
        const site = (profile.sites[origin] ??= {})
        const grants = (site.permissions ??= {})
        for (const k of unanswered)
          if (now.unanswered.includes(k)) setGrant(grants, k, allow ? 'allow' : 'deny')
      })
      if (changes.length && !owner.store.commit(owner.store.revision, changes)) {
        broadcast(owner.store, 'patch', { revision: owner.store.revision, patches: changes })
        refreshPermissions(owner)
      }
    }
    callback(allow)
  }
  const cancel = () => finish(false)
  const navigating = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  }
  const timeout = setTimeout(cancel, 60_000)
  // Permission decisions belong to the window that presented them.
  // A moved document can ask again from its new owner.
  const unregister = whenMoved(guest, cancel)
  guest.once('destroyed', cancel)
  guest.on('did-start-navigation', navigating)
  // A pending question can be answered through the lock or Settings.
  // Never ask again after the user just decided for this same origin.
  const refresh = () => {
    const { allowed, denied } = policy(store, profileId, origin, keys)
    // A settings change alone must never launch an application.
    if (denied || (allowed && !app)) finish(allowed && webURL(guest.getURL())?.origin === origin)
  }
  pending.set(id, { guest, origin, app: !!app, finish, refresh })
  send(owner, 'permission', {
    id,
    guestId: guest.id,
    permission: key,
    label: app?.name ?? permissionNames[key],
    application: app && { scheme: app.scheme, remember: app.remember },
    origin,
  })
}

function setupPermissions(ses: Session, ctx: WindowContext, profileId: ID) {
  setupDevices(ses, ctx, profileId)
  ses.setPermissionCheckHandler((guest, permission, requestingOrigin, details) => {
    const origin = webURL(requestingOrigin)?.origin
    if (!origin || (guest && origin !== webURL(guest.getURL())?.origin)) return false
    if (isDeviceType(permission)) return canRequestDevice(guest, origin, permission, details)
    if (permission === 'display-capture') return false
    if (implicit.has(permission)) return true
    return policy(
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

export function profileSession(ctx: WindowContext, profileId: ID): Session {
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (!profile) throw Error('Unknown profile')
  const isPrivate = ctx.options.mode === 'incognito'
  const ses = session.fromPartition(partition(profileId, isPrivate))
  if (!initialized.has(ses)) {
    initialized.add(ses)
    ses.setUserAgent(ses.getUserAgent().replace(/\s(?:arc-rebuilt|ArcRebuilt|Electron)\/\S+/gi, ''))
    ses.setSpellCheckerEnabled(ctx.store.data.settings.spellcheck)
    setupPermissions(ses, ctx, profileId)
    listenForDownloads(ses, profileId)
    installBlocker(ses, ctx.shared, profileId)
    if (!isPrivate) startExtensions(ctx, ses, profileId)
  }
  return ses
}

export function profileForSession(ctx: WindowContext, ses: Session) {
  return ctx.store.data.profiles.find(
    (p) => session.fromPartition(partition(p.id, ctx.options.mode === 'incognito')) === ses,
  )
}

export async function extensions(ctx: WindowContext, args: Requests['extensions'][0]) {
  const { profileId, op, id } = args
  if (ctx.options.mode === 'incognito') return []
  // Visiting General shouldn't launch extension workers for dormant Profiles.
  if (op === 'activeBlockers' && !initialized.has(session.fromPartition(partition(profileId, false))))
    return []
  const ses = profileSession(ctx, profileId)
  await installed(ses)
  const api = ses.extensions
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
      const { response } = await dialog.showMessageBox(ctx.window, {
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
        forgetDisabled(ext.id)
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
    if (ext && api.getExtension(id)) {
      if (op === 'reload' && storeExtension(ses, ext.path))
        throw Error('Only developer folders can be reloaded.')
      const previous = disabledExtensions(ctx, profileId)
      ctx.library.put(disabledKey, [...previous, { ...ext, disabled: true }])
      try {
        api.removeExtension(id)
      } catch (e) {
        ctx.library.put(disabledKey, previous)
        throw e
      }
      if (op === 'reload') {
        // If the edited manifest is invalid, retain a disabled row. The
        // developer can repair the files and retry without losing the pin.
        await enableExtension(ses, ext)
        forgetDisabled(id)
      }
    }
  }
  if (op === 'enable' && id && inactive) {
    await enableExtension(ses, inactive)
    forgetDisabled(id)
    updates.schedule()
  }
  if (op === 'remove' && id) {
    await removeExtension(ses, id, inactive || undefined)
    forgetDisabled(id)
    updates.forget(ctx, id)
    if (!api.getExtension(id)) changeExtensionPin(ctx, profileId, id, false)
  }
  const all = await enabledExtensions(ses)
  if (op === 'activeBlockers') return all.filter(knownBlocker)
  restoreContentBlocker(
    ctx,
    profileId,
    all.map((ext) => ext.id),
  )
  if (op === 'add' || op === 'remove' || op === 'enable' || op === 'disable')
    ctx.library.put(
      'extensions-' + profileId,
      all.filter((ext) => !storeExtension(ses, ext.path)).map((ext) => ext.path),
    )
  if (op === 'open' || op === 'options') {
    const ext = all.find((e) => e.id === id)
    if (ext) await extensionWindow(ctx, ses, ext, args)
  }
  if (args.manager)
    return [
      ...all,
      ...disabledExtensions(ctx, profileId).filter((item) => !all.some((entry) => entry.id === item.id)),
    ]
      .map((ext) => {
        const unpacked = !storeExtension(ses, ext.path)
        return { ...ext, unpacked, updates: unpacked ? undefined : updates.status(ext.id) }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  return all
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
