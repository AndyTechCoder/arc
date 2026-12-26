import { Menu, MenuItem, nativeImage, type Extension, type Session, type WebContents } from 'electron'
import type { LibraryDB } from './storage'
import { MenuStorage } from './extensionMenuState'
import { extensionAccess } from '../shared/extensionActions'
import { addExtensionMethod, extensionHost } from './extensionHost'
import { currentExtensions } from './extensionIndex'
import { type ExtensionMenuItems, menuText, type MenuBranch, type MenuSite } from './extensionMenuItems'
import { panelController } from './extensionPanels'
import { fromGuest } from './windows'

type Registration = { path: string; items: ExtensionMenuItems; save: () => void }
const snapshots = new WeakMap<Session, MenuStorage>()
export function forgetExtensionMenus(ses: Session, id: string) {
  snapshots.get(ses)?.forget(id)
}
const sessions = new WeakMap<Session, Map<string, Registration>>()

function permitted(ext: Extension) {
  return Array.isArray(ext.manifest.permissions) && ext.manifest.permissions.includes('contextMenus')
}

export function bindExtensionMenus(ses: Session, library: LibraryDB, profile: string) {
  const menus = new Map<string, Registration>()
  const storage = new MenuStorage(library, profile)
  snapshots.set(ses, storage)
  sessions.set(ses, menus)
  function register(ext: Extension) {
    const current = menus.get(ext.id)
    if (current && current.path === ext.path) return current
    const items = storage.load(ext)
    const entry = { path: ext.path, items, save: () => storage.remember(ext, items) }
    menus.set(ext.id, entry)
    return entry
  }
  ses.extensions.on('extension-loaded', (_event, ext) => {
    if (permitted(ext)) register(ext)
  })
  ses.extensions.on('extension-unloaded', (_event, ext) => {
    storage.flush()
    menus.delete(ext.id)
  })
  addExtensionMethod(ses, 'contextMenus.change', (ext, op, id, options) => {
    if (!permitted(ext)) throw Error('This extension needs the contextMenus permission.')
    const entry = register(ext)
    entry.items.change(op, id, options)
    entry.save()
  })
}

function menuSite(params?: Electron.ContextMenuParams): MenuSite {
  if (!params) return 'action'
  const { pageURL, frameURL, selectionText, isEditable, linkURL, srcURL, mediaType, frame } = params
  const frameId = frame && frame !== frame.top ? frame.frameTreeNodeId : 0
  return { pageURL, frameURL, selectionText, isEditable, linkURL, srcURL, mediaType, frameId }
}

// Take the actual WebContents under the pointer. Neither the last active
// window nor the last selected pane necessarily owns this menu.
export function extensionPageMenus(
  guest: WebContents,
  params?: Electron.ContextMenuParams,
  action?: string,
) {
  if (guest.isDestroyed()) return []
  const ses = guest.session
  const menus = sessions.get(ses)
  const host = extensionHost(ses)?.ctx
  const ctx = fromGuest(guest)
  if (!ctx || !menus?.size || !host || !host.store.tabs.has(guest)) return []
  const url = guest.getURL()
  const document = params?.frame
  if (document?.isDestroyed() || document?.detached) return []
  const frameURL = document?.url
  const site = menuSite(params)
  const results: MenuItem[] = []
  for (const [id, entry] of menus) {
    if (action && action !== id) continue
    const ext = ses.extensions.getExtension(id)
    if (!ext || !permitted(ext) || entry.path !== ext.path) continue
    const tree = entry.items.tree(site)
    if (!tree.length) continue
    const build = ({ item, children }: MenuBranch, icon?: Electron.NativeImage): MenuItem => {
      if (item.type === 'separator') return new MenuItem({ type: 'separator' })
      const submenu = children.length ? new Menu() : undefined
      if (submenu) for (const child of children) submenu.append(build(child))
      return new MenuItem({
        type: submenu ? 'submenu' : item.type,
        label: menuText(item.title, site === 'action' ? '' : site.selectionText),
        icon,
        submenu,
        enabled: item.enabled,
        ...(item.type === 'radio' || item.type === 'checkbox' ? { checked: item.checked } : {}),
        click: () => {
          if (
            menus.get(id) !== entry ||
            guest.isDestroyed() ||
            guest.getURL() !== url ||
            fromGuest(guest) !== ctx ||
            !host.store.tabs.has(guest) ||
            ses.extensions.getExtension(id)?.path !== entry.path ||
            document?.isDestroyed() ||
            document?.detached ||
            document?.url !== frameURL
          )
            return
          const info = entry.items.click(item, site)
          if (!info) return
          if (info.checked !== undefined) entry.save()
          const active = host.store.getActiveTabFromWindow(ctx.window) === guest
          const summary = { id: guest.id, windowId: ctx.window.id, active }
          const permissions = ext.manifest.permissions as string[]
          const hosts = Array.isArray(ext.manifest.host_permissions)
            ? ext.manifest.host_permissions.filter((s: unknown) => typeof s === 'string')
            : []
          const readable =
            permissions.includes('tabs') || extensionAccess({ permissions, hosts }, url) !== 'none'
          const tab = readable
            ? { ...host.store.tabDetailsCache.get(guest.id), ...summary, url, title: guest.getTitle() }
            : summary
          if (active) panelController(ses)?.gesture(ctx, id)
          host.router.sendEvent(id, 'contextMenus.onClicked', info, tab)
        },
      })
    }
    if (action) {
      results.push(...tree.map((row) => build(row)))
      continue
    }
    const data = currentExtensions(ctx).find((entry) => entry.id === id)?.icon
    const image = data ? nativeImage.createFromDataURL(data) : undefined
    const icon = image && !image.isEmpty() ? image.resize({ width: 16, height: 16 }) : undefined
    if (tree.length === 1 && tree[0].item.type === 'normal') results.push(build(tree[0], icon))
    else {
      const submenu = new Menu()
      for (const branch of tree) submenu.append(build(branch))
      results.push(new MenuItem({ label: menuText(ext.name), type: 'submenu', icon, submenu }))
    }
  }
  return action ? results : results.sort((a, b) => a.label.localeCompare(b.label))
}
