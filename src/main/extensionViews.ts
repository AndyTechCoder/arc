import { app, Menu, session, type BaseWindow, type Session, type WebContents } from 'electron'
import { pageLabels } from './pageLabels'
import { editItems } from './editItems'
import type { ExtensionView, Requests } from '../shared/bridge'
import { extensionPage } from '../shared/extensionPanel'
import { uid } from '../shared/workspace'
import { whenExtensionUnloads } from './extensionEvents'
import { selectedExtensionProfile } from './extensionHost'
import type { WorkspaceStore } from './storage'
import {
  broadcast,
  partition,
  whenDestroyed,
  whenMainCommit,
  whenMainNavigation,
  type WindowContext,
} from './windows'

// Only browser-owned package documents are eligible. Never enumerate general
// webContents, expose a numeric target ID, or use inspectServiceWorker(), which
// has no way to select the worker for this extension and session in Electron.
const views = new WeakMap<Session, Map<WebContents, ExtensionView>>()

function packagePath(page: WebContents, id: string) {
  if (page.isDestroyed() || page.isCrashed()) return
  const url = URL.parse(page.getURL())
  if (!url || !extensionPage(id, url)) return
  return url.pathname.slice(1, 513) || '/'
}

export function watchExtensionView(
  store: WorkspaceStore,
  profileId: string,
  id: string,
  page: WebContents,
  kind: ExtensionView['kind'],
  owner?: () => BaseWindow,
) {
  const ses = page.session
  let entries = views.get(ses)
  if (!entries) views.set(ses, (entries = new Map()))
  const active = entries
  let closed = false
  const changed = () => {
    if (store.data.profiles.some((p) => p.id === profileId && p.extensionDeveloperMode))
      broadcast(store, 'extensionViewsChanged', profileId)
  }
  const clear = () => {
    if (active.delete(page)) changed()
  }
  const update = () => {
    if (closed) return
    const path = packagePath(page, id)
    if (!path) return clear()
    if (active.get(page)?.path === path) return
    active.set(page, { id, kind, key: uid(), path })
    changed()
  }
  // Revoke the old key even when reloading the same package path.
  whenMainNavigation(page, (e) => {
    if (!e.isSameDocument) clear()
  })
  whenMainCommit(page, update)
  page.on('did-navigate-in-page', (_event, _url, main) => {
    if (main) update()
  })
  page.on('did-stop-loading', update)
  page.on('render-process-gone', clear)
  // Package tabs already use the full browser menu. Transient views
  // have no tab, and a popup disappears when the user leaves it.
  if (owner)
    page.on('context-menu', (event, p) => {
      const target = active.get(page)
      // A tab-specific side panel can move to another browser window.
      const window = owner()
      if (!target || window.isDestroyed()) return
      const frame = p.frame
      const current = () =>
        owner() === window &&
        !window.isDestroyed() &&
        window.isVisible() &&
        active.get(page) === target &&
        packagePath(page, id) === target.path &&
        !frame?.detached
      const developer = () =>
        store.data.profiles.some((p) => p.id === profileId && p.extensionDeveloperMode)
      const { text: caption } = pageLabels(app.getLocale())
      const items: Electron.MenuItemConstructorOptions[] = []
      if (p.isEditable) items.push(...editItems(page, p.editFlags, caption, current))
      else if (p.editFlags.canCopy && p.selectionText)
        items.push({
          label: caption('Copy'),
          click: () => {
            if (current()) page.copy()
          },
        })
      if (developer()) {
        if (items.length) items.push({ type: 'separator' })
        items.push({
          label: caption('Inspect'),
          click: () => {
            if (!current() || !developer()) return
            showTools(page)
            page.inspectElement(p.x, p.y)
          },
        })
      }
      if (!items.length) return
      event.preventDefault()
      Menu.buildFromTemplate(items).popup({ window })
    })
  function release() {
    closed = true
    unsubscribe()
    clear()
  }
  const unsubscribe = whenExtensionUnloads(ses, (ext) => {
    if (ext.id === id) release()
  })
  whenDestroyed(page, release)
}

function showTools(page: WebContents) {
  if (page.isDevToolsOpened()) page.devToolsWebContents?.focus()
  else page.openDevTools({ mode: 'detach' })
}

export function extensionViews(
  ctx: WindowContext,
  { profileId, inspect }: Requests['extensionViews'][0],
) {
  const allowed =
    selectedExtensionProfile(ctx, profileId) &&
    ctx.store.data.profiles.some((p) => p.id === profileId && p.extensionDeveloperMode)
  const results: ExtensionView[] = []
  if (allowed) {
    const ses = session.fromPartition(partition(profileId, false))
    for (const [page, view] of views.get(ses) ?? []) {
      if (inspect && (view.id !== inspect.id || view.key !== inspect.key)) continue
      if (
        packagePath(page, view.id) !== view.path ||
        page.session !== ses ||
        !ses.extensions.getExtension(view.id)
      )
        continue
      if (inspect) {
        showTools(page)
        return []
      }
      results.push(view)
    }
  }
  if (inspect) throw Error('This extension view is no longer available.')
  return results
}
