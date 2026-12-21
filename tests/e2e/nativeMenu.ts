import type { Locator, Page } from 'playwright'
import { expect, type Desktop } from './browser'

export async function focusNativeWindow(d: Desktop, page: Page) {
  const handle = await d.app.browserWindow(page)
  try {
    await d.app.evaluate(({ app }) => app.focus({ steal: true }))
    await expect
      .poll(() =>
        handle.evaluate((w) => {
          w.show()
          w.focus()
          return w.isFocused()
        }),
      )
      .toBe(true)
  } finally {
    await handle.dispose()
  }
}

// Use the built native Menu and actual click callback. OS menus do not
// belong to the renderer's DOM and cannot be picked with page.locator.
export async function pick(
  d: Desktop,
  row: Locator | (() => Promise<void>),
  path: string[],
  option = false,
  button: 'right' | 'left' = 'right',
) {
  await d.app.evaluate(({ Menu }, labels) => {
    const menuClass = Menu as typeof Menu & { picked?: string }
    delete menuClass.picked
    const original = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = original
      let choices = this.items
      for (let i = 0; i < labels.length; i++) {
        const action = choices.find((item) => item.label === labels[i])
        if (!action || !action.enabled) {
          menuClass.picked =
            'Missing or disabled ' + labels[i] + ': ' + choices.map((item) => item.label).join(' / ')
          options?.callback?.()
          return
        }
        if (i === labels.length - 1) {
          Reflect.apply(action.click, action, [
            {},
            options?.window,
            (options?.window as Electron.BrowserWindow | undefined)?.webContents,
          ])
          menuClass.picked = 'selected'
          return
        }
        choices = action.submenu?.items ?? []
      }
    }
  }, path)
  if (typeof row === 'function') await row()
  else await row.click({ button, modifiers: option ? ['Alt'] : [] })
  await expect
    .poll(() => d.app.evaluate(({ Menu }) => (Menu as typeof Menu & { picked?: string }).picked))
    .toBe('selected')
}

export const applicationAction = (d: Desktop, id: string) =>
  d.app.evaluate(({ Menu, BaseWindow }, id) => {
    const entry = Menu.getApplicationMenu()!.getMenuItemById(id)
    if (!entry?.enabled || !entry.visible) throw new Error('Unavailable menu command ' + id)
    const win = BaseWindow.getFocusedWindow() as Electron.BrowserWindow | null
    Reflect.apply(entry.click, entry, [{}, win, win?.webContents])
  }, id)
export const dockAction = (d: Desktop, id: string) =>
  d.app.evaluate(({ app }, id) => {
    const entry = app.dock?.getMenu()?.getMenuItemById(id)
    if (!entry?.enabled || !entry.visible) throw new Error('Unavailable Dock command ' + id)
    Reflect.apply(entry.click, entry, [{}, null, undefined])
  }, id)
