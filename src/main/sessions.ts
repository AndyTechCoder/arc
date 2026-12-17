import {
  BrowserWindow,
  desktopCapturer,
  dialog,
  session,
  type Extension,
  type Session,
  type WebContents,
} from 'electron'
import { join } from 'node:path'
import { produceWithPatches } from 'immer'
import { checkGrants, permissionKeys, setGrant } from '../shared/permissions'
import { readFile } from 'node:fs/promises'
import { listenForDownloads } from './downloads'
import { installed, startExtensions, storeExtension, removeExtension } from './extensions'
import { installBlocker } from './filters'
import { fromGuest, partition, send, broadcast, type WindowContext } from './windows'
import { uid } from '../shared/workspace'
import { webURL } from '../shared/urls'
import type { ID } from '../shared/types'
import type { ExtensionInfo, Requests } from '../shared/bridge'

const initialized = new WeakSet<Session>()
const pending = new Map<
  string,
  {
    guest: WebContents
    origin: string
    finish: (allow: boolean, save?: boolean) => void
    refresh: () => void
  }
>()
const permissionNames: Record<string, string> = {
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
const implicit = new Set([
  'fullscreen',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'background-sync',
])

export function refreshPermissions(ctx: WindowContext) {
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

function setupPermissions(ses: Session, ctx: WindowContext, profileId: ID) {
  const policy = (origin: string, keys: string[]) =>
    checkGrants(
      ctx.shared.data.profiles.find((p) => p.id === profileId)?.sites[origin]?.permissions,
      keys,
    )
  ses.setPermissionCheckHandler((guest, permission, requestingOrigin, details) => {
    const origin = webURL(requestingOrigin)?.origin
    if (!origin || (guest && origin !== webURL(guest.getURL())?.origin)) return false
    if (implicit.has(permission)) return true
    return policy(
      origin,
      permissionKeys(permission, details.mediaType ? [details.mediaType] : undefined),
    ).allowed
  })
  ses.setPermissionRequestHandler((guest, permission, callback, details) => {
    const owner = fromGuest(guest)
    const origin = webURL(details.requestingUrl)?.origin
    if (!owner || !origin || origin !== webURL(guest.getURL())?.origin) return callback(false)
    if (implicit.has(permission)) return callback(true)
    const keys = permissionKeys(permission, 'mediaTypes' in details ? details.mediaTypes : undefined)
    if (keys.some((k) => !Object.hasOwn(permissionNames, k))) return callback(false)
    const { denied, allowed, unanswered } = policy(origin, keys)
    if (denied || allowed) return callback(allowed)
    // Bound a misbehaving page to a handful of outstanding prompts.
    if ([...pending.values()].filter((p) => p.guest === guest).length >= 5) return callback(false)
    const key = unanswered.length > 1 ? 'media' : unanswered[0]
    const id = uid()
    const finish = (allow: boolean, save = false) => {
      if (!pending.delete(id)) return
      clearTimeout(timeout)
      guest.off('destroyed', cancel)
      guest.off('did-start-navigation', navigating)
      if (!owner.window.isDestroyed()) send(owner, 'permissionClosed', id)
      if (guest.isDestroyed() || owner.window.isDestroyed()) return callback(false)
      const now = policy(origin, keys)
      if (now.denied || !ctx.shared.data.profiles.some((p) => p.id === profileId)) return callback(false)
      if (save) {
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
    guest.once('destroyed', cancel)
    guest.on('did-start-navigation', navigating)
    // A pending question can be answered through the lock or Settings.
    // Never ask again after the user just decided for this same origin.
    const refresh = () => {
      const { allowed, denied } = policy(origin, keys)
      if (denied || allowed) finish(allowed && webURL(guest.getURL())?.origin === origin)
    }
    pending.set(id, { guest, origin, finish, refresh })
    send(owner, 'permission', {
      id,
      guestId: guest.id,
      permission: key,
      label: permissionNames[key],
      origin,
    })
  })
  ses.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        if (!request.userGesture || !webURL(request.securityOrigin)) return callback({})
        const sources = await desktopCapturer.getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 0, height: 0 },
        })
        const { response } = await dialog.showMessageBox({
          message: 'Share your screen with ' + request.securityOrigin + '?',
          detail: 'Choose a screen or window to share.',
          buttons: ['Cancel', ...sources.slice(0, 12).map((s) => s.name)],
          defaultId: 0,
          cancelId: 0,
        })
        if (!response) return callback({})
        callback({ video: sources[response - 1] })
      } catch {
        callback({})
      }
    },
    { useSystemPicker: true },
  )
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

async function extensionInfo(ext: Extension): Promise<ExtensionInfo> {
  const { manifest, id, name, version, path } = ext
  const popup = (manifest.action ?? manifest.browser_action)?.default_popup
  const options = manifest.options_page ?? manifest.options_ui?.page
  const result: ExtensionInfo = { id, name, version, path, popup, options }
  const icon = manifest.icons?.[48] ?? manifest.icons?.[32] ?? manifest.icons?.[128]
  if (typeof icon === 'string' && !icon.includes('..') && icon.endsWith('.png')) {
    try {
      result.icon = 'data:image/png;base64,' + (await readFile(join(path, icon))).toString('base64')
    } catch {
      /* An extension is usable without an icon. */
    }
  }
  return result
}

export async function extensions(ctx: WindowContext, { profileId, op, id }: Requests['extensions'][0]) {
  if (ctx.options.mode === 'incognito') return []
  const ses = profileSession(ctx, profileId)
  await installed(ses)
  const api = ses.extensions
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
      if (response === 1) await api.loadExtension(filePaths[0])
    }
  }
  if (op === 'remove' && id) await removeExtension(ses, id)
  const all = await Promise.all(
    api
      .getAllExtensions()
      .filter((ext) => !!ext.path)
      .map(extensionInfo),
  )
  if (op === 'add' || op === 'remove')
    ctx.library.put(
      'extensions-' + profileId,
      all.filter((ext) => !storeExtension(ses, ext.path)).map((ext) => ext.path),
    )
  if (op === 'open' || op === 'options') {
    const ext = all.find((e) => e.id === id)
    const path = op === 'open' ? ext?.popup : ext?.options
    if (ext && path) {
      const url = new URL(path, 'chrome-extension://' + ext.id + '/')
      if (url.protocol !== 'chrome-extension:' || url.hostname !== ext.id)
        throw Error('Unsupported extension URL')
      const popup = new BrowserWindow({
        title: ext.name,
        width: op === 'open' ? 472 : 760,
        height: op === 'open' ? 380 : 620,
        minimizable: op !== 'open',
        maximizable: op !== 'open',
        fullscreenable: op !== 'open',
        parent: ctx.window,
        autoHideMenuBar: true,
        webPreferences: { session: ses, sandbox: true, nodeIntegration: false, contextIsolation: true },
      })
      popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      popup.webContents.on('will-navigate', (e, href) => {
        if (URL.parse(href)?.protocol !== 'chrome-extension:') e.preventDefault()
      })
      if (op === 'open')
        popup.on('blur', () => {
          if (!popup.isDestroyed()) popup.close()
        })
      await popup.loadURL(url.href)
    }
  }
  return all
}
