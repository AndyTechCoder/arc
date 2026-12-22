import { hostOfGuest, whenMoved } from './windows'
import { watchStore } from './extensionSchedule'
import { moveExtensionTab } from './extensionMenu'
import { type BaseWindow, dialog, session, webContents, type Session, type WebContents } from 'electron'
import { askSheet } from './sheets'
import { changeExtensionPin, restoreContentBlocker } from './extensionPreferences'
import { refreshExtensions } from './extensionIndex'
import { join, isAbsolute } from 'node:path'
import { extensionPath, storeRootFor } from './extensionPaths'
import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { ExtensionInfo } from '../shared/bridge'
import { positionActionPopup } from './extensionWindow'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, uninstallExtension, loadAllExtensions } from 'electron-chrome-web-store'
import { broadcast, fromGuest, send, windows, type WindowContext } from './windows'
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
const tickets = new Map<
  string,
  { window: WindowContext; session: Session; finish: (tab: WebContents) => void }
>()

export function tabReady(ctx: WindowContext, key: string, id: number) {
  const ticket = tickets.get(key)
  const tab = webContents.fromId(id)
  if (
    !ticket ||
    ticket.window !== ctx ||
    !tab ||
    tab.session !== ticket.session ||
    hostOfGuest(tab) !== ctx.window.webContents
  )
    return
  tickets.delete(key)
  ticket.finish(tab)
}

async function ask(win: BaseWindow, message: string, detail: string, ok = 'Allow') {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Cancel', ok],
    defaultId: 0,
    cancelId: 0,
    message,
    detail,
  })
  return response === 1
}

export function startExtensions(ctx: WindowContext, ses: Session, profileId: string) {
  if (ready.has(ses) || ctx.options.mode === 'incognito' || !ses.getStoragePath()) return
  const library = ctx.library
  const owner = () => {
    const candidates = [...windows.values()].filter(
      (c) =>
        c.shared === ctx.shared &&
        (c.options.mode === 'browser' ||
          (c.options.mode === 'blank' && c.options.profileId === profileId)) &&
        !c.window.isDestroyed(),
    )
    return candidates.find((c) => c.window.isFocused()) ?? candidates[0]
  }
  const updates = watchStore(ses, ctx, profileId, owner)
  const extensions = new ElectronChromeExtensions({
    session: ses,
    createTab: async ({ url, active, windowId }) => {
      const target =
        (windowId !== undefined
          ? [...windows.values()].find(
              (c) =>
                c.window.id === windowId &&
                c.shared === ctx.shared &&
                (c.options.mode === 'browser' ||
                  (c.options.mode === 'blank' && c.options.profileId === profileId)),
            )
          : undefined) ?? owner()
      if (!target || !url || !webURL(url)) throw Error('This tab cannot be opened.')
      const key = uid()
      const tab = await new Promise<WebContents>((resolve, reject) => {
        const timeout = setTimeout(() => {
          tickets.delete(key)
          reject(Error('Tab did not load in time'))
        }, 20_000)
        tickets.set(key, {
          window: target,
          session: ses,
          finish: (wc) => {
            clearTimeout(timeout)
            resolve(wc)
          },
        })
        send(target, 'extensionTab', { profileId, key, url, active: active !== false })
      })
      return [tab, target.window]
    },
    selectTab: (tab) => {
      if (fromBrowser.has(tab)) return
      const c = fromGuest(tab)
      if (c && !tab.isDestroyed()) send(c, 'selectGuest', tab.id)
    },
    removeTab: (tab) => {
      const c = fromGuest(tab)
      if (c && !tab.isDestroyed()) send(c, 'closeGuest', tab.id)
    },
    requestPermissions: async (ext, { permissions, origins }) => {
      const c = owner()
      return c
        ? ask(
            c.window,
            'Allow additional access for “' + ext.name + '”?',
            [...(permissions ?? []), ...(origins ?? [])].join('\n').slice(0, 1400),
          )
        : false
    },
  })
  // Both the browser and chrome.action.openPopup can create the window.
  // Only the matching extension's top frame receives a sizing request.
  ses.registerPreloadScript({
    id: 'arc-extension-size',
    type: 'frame',
    filePath: join(__dirname, 'extension-popup.cjs'),
  })
  extensions.on('browser-action-popup-created', (popup) => positionActionPopup(profileId, popup))
  const changed = (removed?: string) => {
    refreshExtensions(ses, profileId, removed)
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  const installing = new Set<string>()
  ses.extensions.on('extension-loaded', (_event, ext) => {
    if (updates.applying(ext.id)) return
    if (installing.delete(ext.id) && storeExtension(ses, ext.path))
      changeExtensionPin(ctx, profileId, ext.id, true)
    changed()
  })
  ses.extensions.on('extension-unloaded', (_event, ext) => {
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
      const access = new Set([
        ...(manifest.permissions ?? []),
        ...(manifest.host_permissions ?? []),
        ...(manifest.content_scripts ?? []).flatMap((script) => script.matches ?? []),
      ])
      const clean = (s: string) =>
        String(s)
          .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/gu, ' ')
          .trim()
      const name = clean(localizedName || manifest.name)
      if (!name || name.length > 256 || [...access].some((p) => typeof p !== 'string' || !clean(p)))
        return { action: 'deny' }
      const choice = await askSheet(
        owner,
        {
          kind: 'install',
          id: uid(),
          name,
          guestId: guest.id,
          icon:
            icon?.isEmpty() === false ? icon.resize({ width: 128, height: 128 }).toDataURL() : undefined,
          access: [...access].map(clean),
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
      updates.schedule(30000)
      if (ctx.shared.data.profiles.some((p) => p.id === profileId && p.useExtensionBlocker))
        restoreContentBlocker(
          ctx,
          profileId,
          ses.extensions.getAllExtensions().map((ext) => ext.id),
        )
    }),
  )
}

export async function installed(ses: Session) {
  await ready.get(ses)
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

export async function enableExtension(ses: Session, inactive: ExtensionInfo) {
  const api = ses.extensions
  const { path, id } = inactive
  const changed = Error('The extension at this location has changed. Remove it and add it again.')
  // Every store package carries its identity in the manifest. Check this
  // before letting a replacement package start its background worker.
  const raw = await readFile(join(path, 'manifest.json'), 'utf8')
  let key
  try {
    key = JSON.parse(raw.replace(/^\uFEFF/, ''))?.key
  } catch {
    // Unpacked developer folders can contain comments in their manifests.
  }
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
}

export async function removeExtension(ses: Session, id: string, disabled?: ExtensionInfo) {
  const ext = ses.extensions.getExtension(id) ?? disabled
  if (!ext || ext.id !== id || !/^[a-p]{32}$/.test(id)) return
  if (storeExtension(ses, ext.path))
    await uninstallExtension(id, { session: ses, extensionsPath: extensionPath(ses) })
  else if (!disabled) ses.extensions.removeExtension(id)
}

export function trackGuest(ctx: WindowContext, guest: WebContents) {
  if (ctx.options.mode === 'incognito') return
  const host = ElectronChromeExtensions.fromSession(guest.session)
  if (!host) return
  browserSelection(guest, () => host.addTab(guest, ctx.window))
  whenMoved(guest, (next) => moveExtensionTab(guest, next.window))
  // ElectronChromeExtensions drops destroyed tabs through its own listener.
}

export function selectGuest(guest: WebContents) {
  browserSelection(guest, () => ElectronChromeExtensions.fromSession(guest.session)?.selectTab(guest))
}

export function extensionMenu(guest: WebContents, params: Electron.ContextMenuParams) {
  return ElectronChromeExtensions.fromSession(guest.session)?.getContextMenuItems(guest, params) ?? []
}
