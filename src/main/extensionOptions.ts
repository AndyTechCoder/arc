import type { Session, WebContents } from 'electron'
import { extensionCaller, handleBrowserRequest } from './extensionHost'
import { enabledExtensions } from './extensionIndex'
import { extensionWindow } from './extensionWindow'
import { optionsURL, hasOptionsPage } from './extensionDocuments'
import { fromGuest, send, type WindowContext } from './windows'

type Open = (id: string, preferred?: WindowContext) => Promise<void>
const settings = new WeakMap<Session, Open>()

export function showOptions(ses: Session, id: string, preferred: WindowContext) {
  return settings.get(ses)?.(id, preferred)
}

export function bindOptions(
  ses: Session,
  profileId: string,
  owner: () => WindowContext | undefined,
  candidates: () => WindowContext[],
  tabs: Set<WebContents>,
  create: (ctx: WindowContext, ext: Electron.Extension) => Promise<WebContents>,
) {
  const opening = new Map<string, Promise<void>>()
  const show: Open = async (id, preferred) => {
    const ext = ses.extensions.getExtension(id)
    if (!ext || !optionsURL(ses, id)) throw Error('Could not create an options page.')
    const pending = opening.get(id)
    if (pending) return pending
    const available = candidates()
    const target = preferred && available.includes(preferred) ? preferred : owner()
    if (!target) throw Error('No active browser.')
    // options_ui defaults to an embedded settings dialog. Keep the
    // separate settings surface for this case. Legacy options_page and
    // an explicit open_in_tab request use a normal sidebar tab.
    if (ext.manifest.options_ui && !ext.manifest.options_ui.open_in_tab) {
      const item = (await enabledExtensions(ses)).find((e) => e.id === id)
      if (!item || target.window.isDestroyed() || !ses.extensions.getExtension(id)) return
      await extensionWindow(target, ses, item, { op: 'options', profileId, id })
      return
    }
    for (const tab of tabs) {
      if (tab.isDestroyed() || tab.session !== ses || !hasOptionsPage(tab, id)) continue
      const context = fromGuest(tab)
      if (!context || !available.includes(context)) continue
      const win = context.window
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      send(context, 'selectGuest', tab.id)
      return
    }
    const task = create(target, ext).then(() => {})
    opening.set(id, task)
    try {
      await task
    } finally {
      opening.delete(id)
    }
  }
  settings.set(ses, show)
  // Keep the extension host's sender checks and confine the command
  // to the calling extension's manifest in its own session.
  handleBrowserRequest(ses, 'runtime.openOptionsPage', (_original, event) =>
    show(extensionCaller(event).id),
  )
}
