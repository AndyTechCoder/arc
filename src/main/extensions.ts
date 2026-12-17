import { BrowserWindow, dialog, session, webContents, type Session, type WebContents } from 'electron'
import { refreshExtensions } from './extensionIndex'
import { join, sep } from 'node:path'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, uninstallExtension } from 'electron-chrome-web-store'
import { broadcast, fromGuest, send, windows, type WindowContext } from './windows'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'

export function startExtensionIcons() {
  // Only browser chrome resolves dynamic action icons.
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)
}
const ready = new WeakMap<Session, Promise<void>>()
const tickets = new Map<
  string,
  { window: WindowContext; session: Session; finish: (tab: WebContents) => void }
>()
const extensionPath = (ses: Session) => join(ses.getStoragePath()!, 'Web Store Extensions')

export function tabReady(ctx: WindowContext, key: string, id: number) {
  const ticket = tickets.get(key)
  const tab = webContents.fromId(id)
  if (
    !ticket ||
    ticket.window !== ctx ||
    !tab ||
    tab.session !== ticket.session ||
    tab.hostWebContents !== ctx.window.webContents
  )
    return
  tickets.delete(key)
  ticket.finish(tab)
}

async function ask(win: BrowserWindow, message: string, detail: string, ok = 'Allow') {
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
  new ElectronChromeExtensions({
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
  const changed = (removed?: string) => {
    refreshExtensions(ses, profileId, removed)
    broadcast(ctx.shared, 'extensionsChanged', profileId)
  }
  ses.extensions.on('extension-loaded', () => changed())
  ses.extensions.on('extension-unloaded', (_event, ext) => changed(ext.id))
  const extensionsPath = extensionPath(ses)
  const task = installChromeWebStore({
    session: ses,
    extensionsPath,
    autoUpdate: false,
    allowUnpackedExtensions: false,
    minimumManifestVersion: 3,
    beforeInstall: async ({ frame, manifest, localizedName, id }) => {
      const origin = webURL(frame.url)?.origin
      const guest = webContents.fromFrame(frame)
      const win = guest && fromGuest(guest)?.window
      if (
        !win ||
        frame !== guest.mainFrame ||
        guest.session !== ses ||
        origin !== 'https://chromewebstore.google.com' ||
        !win.isFocused()
      )
        return { action: 'deny' }
      const access = [...(manifest.permissions ?? []), ...(manifest.host_permissions ?? [])]
        .map(String)
        .slice(0, 40)
      const detail =
        'Only add extensions you trust. This extension can use the following permissions in this Profile.\n\n' +
        (access.join('\n').slice(0, 1500) || 'No additional permissions requested.') +
        '\n\n' +
        id
      const approved = await ask(
        win,
        'Add “' + (localizedName || manifest.name) + '”?',
        detail,
        'Add Extension',
      )
      return { action: approved ? 'allow' : 'deny' }
    },
  }).catch((e) => {
    console.error('Chrome Web Store unavailable', e)
    const target = owner()
    if (target) send(target, 'toast', 'Chrome Web Store access is unavailable.')
  })
  const local = library
    .get<string[]>('extensions-' + profileId, [])
    .filter((path) => !path.startsWith(extensionsPath))
    .map((dir) =>
      ses.extensions.loadExtension(dir).catch(() => {
        const target = owner()
        if (target) send(target, 'toast', 'An unpacked extension could not be loaded.')
      }),
    )
  ready.set(
    ses,
    Promise.all([task, ...local]).then(() => {}),
  )
}

export async function installed(ses: Session) {
  await ready.get(ses)
}

export function storeExtension(ses: Session, path: string) {
  return path.startsWith(extensionPath(ses) + sep)
}

export async function removeExtension(ses: Session, id: string) {
  const ext = ses.extensions.getExtension(id)
  if (!ext) return
  if (storeExtension(ses, ext.path))
    await uninstallExtension(id, { session: ses, extensionsPath: extensionPath(ses) })
  else ses.extensions.removeExtension(id)
}

export function trackGuest(ctx: WindowContext, guest: WebContents) {
  if (ctx.options.mode === 'incognito') return
  const host = ElectronChromeExtensions.fromSession(guest.session)
  if (!host) return
  host.addTab(guest, ctx.window)
  // ElectronChromeExtensions drops destroyed tabs through its own listener.
}

export function selectGuest(guest: WebContents) {
  ElectronChromeExtensions.fromSession(guest.session)?.selectTab(guest)
}

export function extensionMenu(guest: WebContents, params: Electron.ContextMenuParams) {
  return ElectronChromeExtensions.fromSession(guest.session)?.getContextMenuItems(guest, params) ?? []
}
