import type { Extension, Session, WebContents } from 'electron'
import type { TabChange } from '../shared/bridge'
import { extensionHighlight } from '../shared/extensionHighlight'
import { findPage } from '../shared/workspace'
import { addExtensionMethod } from './extensionHost'
import { extensionRows } from './extensionTabs'
import { browserFullScreen } from './fullscreen'
import { fromGuest, type WindowContext } from './windows'

type Row = ReturnType<typeof extensionRows>[number]

export function bindHighlights(
  ses: Session,
  candidates: () => WindowContext[],
  owner: () => WindowContext | undefined,
  change: (guest: WebContents, details: TabChange) => Promise<void>,
  describe: (guest: WebContents, extension: Extension) => object,
) {
  // For consecutive updates, compute the next selection from the
  // completed one. The first page in the request receives focus.
  let previous = Promise.resolve()
  function enqueue<T>(operation: () => Promise<T>) {
    const next = previous.then(operation)
    previous = next.then(
      () => {},
      () => {},
    )
    return next
  }

  async function select(context: WindowContext, rows: Row[]) {
    const first = rows[0]
    if (!first) throw Error('At least one tab must remain highlighted.')
    const pages = rows.map((row) => row.pageId)
    const selection = extensionHighlight(
      context.store.data,
      pages,
      first.profileId,
      context.state.spaceId,
    )
    if (!selection) throw Error('Choose sidebar tabs in the same Space.')
    await change(first.guest, { highlight: { pages, spaceId: selection.spaceId } })
    const actual = new Set(context.state.highlighted)
    const expected = new Set(selection.ids)
    if (
      context.window.isDestroyed() ||
      context.state.spaceId !== selection.spaceId ||
      context.state.activePageId !== first.pageId ||
      [...actual].some((id) => !expected.has(findPage(context.store.data, id)?.tab.id ?? '')) ||
      rows.some(
        ({ guest, pageId }) =>
          guest.isDestroyed() || fromGuest(guest) !== context || !actual.has(pageId),
      )
    )
      throw Error('Tab selection is no longer available.')
  }

  addExtensionMethod(ses, 'tabs.highlight', (extension, options) =>
    enqueue(async () => {
      const { tabs, windowId } = (options ?? {}) as chrome.tabs.HighlightInfo
      const context =
        windowId === undefined || windowId === -2
          ? owner()
          : candidates().find((c) => c.window.id === windowId)
      if (!context) throw Error('Window is no longer available.')
      const live = extensionRows(ses, context)
      const indices = new Set(Array.isArray(tabs) ? tabs : [tabs])
      const requested = [...indices].map((index) => {
        if (!Number.isSafeInteger(index) || index < 0 || !live[index] || live[index].index !== index)
          throw Error('Tab index out of range.')
        return live[index]
      })
      await select(context, requested)
      const win = context.window
      const { x: left, y: top, width, height } = win.getBounds()
      return {
        id: win.id,
        focused: win.isFocused(),
        left,
        top,
        width,
        height,
        type: 'normal',
        incognito: false,
        alwaysOnTop: win.isAlwaysOnTop(),
        state: browserFullScreen(context)
          ? 'fullscreen'
          : win.isMinimized()
            ? 'minimized'
            : win.isMaximized()
              ? 'maximized'
              : 'normal',
        tabs: extensionRows(ses, context).map(({ guest }) => describe(guest, extension)),
      }
    }),
  )

  // tabs.update({highlighted}) adds or subtracts one complete split.
  // Removing the active tab keeps focus in the remaining selection.
  return (guest: WebContents, highlighted: boolean) =>
    enqueue(async () => {
      const context = !guest.isDestroyed() && fromGuest(guest)
      if (!context || !candidates().includes(context)) throw Error('Window is no longer available.')
      const live = extensionRows(ses, context)
      const target = live.find((row) => row.guest === guest)
      if (!target) throw Error('Tab is no longer available.')
      const selected = new Set(context.state.highlighted)
      if (selected.has(target.pageId) === highlighted) return
      const group = findPage(context.store.data, target.pageId)?.tab
      if (!group) throw Error('Choose a sidebar tab.')
      for (const page of group.pages) selected.delete(page.id)
      const remaining = live.filter((row) => selected.has(row.pageId))
      const active = remaining.findIndex((row) => row.pageId === context.state.activePageId)
      if (highlighted) remaining.unshift(target)
      else if (active > 0) remaining.unshift(...remaining.splice(active, 1))
      await select(context, remaining)
    })
}
