import { hostOfGuest } from './windows'
import { Menu, MenuItem, dialog, webContents, type Session } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { extensionAccess } from '../shared/extensionActions'
import { shortcutText } from '../shared/commands'
import type { ExtensionInfo, Requests } from '../shared/bridge'
import { extensions, profileSession } from './sessions'
import type { WindowContext } from './windows'

type Choice = Requests['extensionMenu'][1]
type Command = Choice | 'remove' | 'options'
type Row = Electron.MenuItemConstructorOptions

// Adapt the pinned host implementation here. Its public API has no entry
// points for action menus, binding a command or dispatching its event.
function extensionHost(ses: Session) {
  type Host = {
    ctx?: {
      store: {
        buildMenuItems?(id: string, context: 'action' | 'browser_action'): MenuItem[]
        getActiveTabFromWindow(win: Electron.BaseWindow): Electron.WebContents | undefined
        tabDetailsCache: Map<number, Record<string, unknown>>
        tabToWindow: WeakMap<Electron.WebContents, Electron.BaseWindow>
        windowToActiveTab: WeakMap<Electron.BaseWindow, Electron.WebContents>
        addWindow(win: Electron.BaseWindow): void
      }
      router: {
        broadcastEvent(event: string, ...args: unknown[]): void
        sendEvent(id: string, event: string, ...args: unknown[]): void
      }
    }
    api?: { commands?: { commandMap: Map<string, { name: string; shortcut: string }[]> } }
  }
  return ElectronChromeExtensions.fromSession(ses) as unknown as Host | undefined
}

// The pinned extension host has no reparent API. Removing and registering
// the same tab a second time would close it and stack navigation observers.
// Keep the tab ID, update the existing record and deliver detach/attach.
export function moveExtensionTab(tab: Electron.WebContents, win: Electron.BaseWindow) {
  const context = extensionHost(tab.session)?.ctx
  if (!context) return
  const { store, router } = context
  const prior = store.tabToWindow.get(tab)
  if (!prior || prior === win || prior.isDestroyed() || win.isDestroyed()) return
  const detail = store.tabDetailsCache.get(tab.id)
  const oldPosition = detail?.index ?? -1
  if (store.windowToActiveTab.get(prior) === tab) store.windowToActiveTab.delete(prior)
  store.addWindow(win)
  store.tabToWindow.set(tab, win)
  if (detail) Object.assign(detail, { windowId: win.id, active: false, highlighted: false })
  router.broadcastEvent('tabs.onDetached', tab.id, { oldWindowId: prior.id, oldPosition })
  router.broadcastEvent('tabs.onAttached', tab.id, { newWindowId: win.id, newPosition: oldPosition })
}

export function bindCommands(
  ctx: WindowContext,
  profileId: string,
  items: ExtensionInfo[],
  keys: Map<string, string>,
) {
  if (!items.length) return
  const commands = extensionHost(profileSession(ctx, profileId))?.api?.commands?.commandMap
  if (!commands) return
  for (const { id } of items) {
    for (const row of commands.get(id) ?? []) {
      const key =
        row.name === '_execute_action' || row.name === '_execute_browser_action'
          ? id
          : id + ':' + row.name
      row.shortcut = shortcutText(keys.get(key) ?? '', process.platform === 'darwin')
    }
  }
}

export function invokeCommand(ctx: WindowContext, profileId: string, ext: ExtensionInfo, name: string) {
  if (ctx.options.mode === 'incognito' || ctx.window.isDestroyed()) return
  const ses = profileSession(ctx, profileId)
  const host = extensionHost(ses)?.ctx
  const live = ses.extensions.getExtension(ext.id)
  if (!host || live?.path !== ext.path || !live.manifest.commands?.[name]) return
  const guest = ctx.state.menu?.web ? host.store.getActiveTabFromWindow(ctx.window) : undefined
  let tab
  if (guest && guest.session === ses && hostOfGuest(guest) === ctx.window.webContents) {
    const url = guest.getURL()
    // A content script's matches alone don't grant chrome.tabs access.
    const hosts = Array.isArray(live.manifest.host_permissions)
      ? live.manifest.host_permissions.filter((s: unknown) => typeof s === 'string')
      : []
    const readable =
      ext.permissions?.includes('tabs') || extensionAccess({ ...ext, hosts }, url) !== 'none'
    const summary = { id: guest.id, windowId: ctx.window.id, active: true }
    tab = readable
      ? { ...host.store.tabDetailsCache.get(guest.id), ...summary, url, title: guest.getTitle() }
      : summary
  }
  host.router.sendEvent(ext.id, 'commands.onCommand', name, tab)
}

// Retain the original MenuItems, including submenus, so their events go to
// the installing extension and the selected tab.
function actionItems(ses: Session, id: string) {
  const store = extensionHost(ses)?.ctx?.store
  try {
    const items = store?.buildMenuItems?.(id, 'action')
    return items?.length ? items : (store?.buildMenuItems?.(id, 'browser_action') ?? [])
  } catch {
    return []
  }
}

export async function extensionMenu(
  ctx: WindowContext,
  { profileId, id, tabId }: Requests['extensionMenu'][0],
): Promise<Choice> {
  if (ctx.options.mode === 'incognito') return null
  const ses = profileSession(ctx, profileId)
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (!profile) return null
  const item = (await extensions(ctx, { op: 'list', profileId, manager: true })).find(
    (item) => item.id === id && !item.disabled,
  )
  if (!item || ctx.window.isDestroyed()) return null
  const guest = tabId !== undefined ? webContents.fromId(tabId) : undefined
  if (guest && (guest.session !== ses || hostOfGuest(guest) !== ctx.window.webContents)) return null
  const url = guest?.getURL() ?? ''
  const site = URL.parse(url)?.hostname
  const pinned = profile.pinnedExtensions?.includes(id)
  const choice = await new Promise<Command>((resolve) => {
    const menu = new Menu()
    const add = (opts: Row) => menu.append(new MenuItem(opts))
    const row = (label: string, cmd: Command) => add({ label, click: () => resolve(cmd) })
    const divider = () => add({ type: 'separator' })
    row(item.name.replaceAll('&', '&&'), item.unpacked ? 'manage' : 'store')
    divider()
    if (guest) {
      const actions = actionItems(ses, id)
      for (const action of actions) menu.append(action)
      if (actions.length) divider()
    }
    const access = extensionAccess(item, url)
    // Electron accepts or rejects access through the installed manifest.
    // Report what it requested. Never imply that a disabled checkbox can
    // enforce Chrome's withheld-host policies in another process.
    if (access === 'none') add({ label: "Can't Read or Change Site's Data", enabled: false })
    else
      add({
        label: 'This Can Read and Change Site Data',
        submenu: [
          {
            label: 'When You Click the Extension',
            type: 'checkbox',
            checked: access === 'click',
            enabled: false,
          },
          { label: 'On ' + site, type: 'checkbox', checked: access === 'site', enabled: false },
          { label: 'On All Sites', type: 'checkbox', checked: access === 'all', enabled: false },
          { type: 'separator' },
          { label: 'Learn More', click: () => resolve('help') },
        ],
      })
    divider()
    if (item.options) row('Options', 'options')
    row('Remove from Arc', 'remove')
    row(pinned ? 'Unpin' : 'Pin', 'pin')
    divider()
    row('Manage Extension', 'manage')
    row('View Web Permissions', 'permissions')
    menu.popup({ window: ctx.window, callback: () => setImmediate(() => resolve(null)) })
  })
  if (ctx.window.isDestroyed() || ses.extensions.getExtension(id)?.path !== item.path) return null
  if (choice === 'options') {
    await extensions(ctx, { profileId, id, op: 'options' })
    return null
  }
  if (choice === 'remove') {
    const { response } = await dialog.showMessageBox(ctx.window, {
      type: 'question',
      message: 'Remove “' + item.name + '”?',
      detail: item.unpacked
        ? 'The original extension folder will stay on disk.'
        : 'The extension will be removed from this Profile.',
      buttons: ['Cancel', 'Remove'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 1 && ses.extensions.getExtension(id)?.path === item.path)
      await extensions(ctx, { op: 'remove', profileId, id })
    return null
  }
  return choice
}
