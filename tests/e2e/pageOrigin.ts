import { expect, type Desktop } from './browser'

// CSS geometry alone can pass while a sibling Chromium view stays at
// the previous sidebar or Library offset until the next input event.
export async function expectPageOrigin(d: Desktop, left: number) {
  const page = d.page.locator('.page-frame.active.visible webview')
  if (!(await page.evaluate((el) => el.hasAttribute('data-native-page')))) return
  const id = await page.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  const win = await d.app.browserWindow(d.page)
  try {
    await expect
      .poll(() =>
        win.evaluate((w: Electron.BaseWindow, id: number) => {
          for (const clip of w.contentView.children) {
            if (!clip.getVisible()) continue
            for (const child of clip.children) {
              if ((child as Electron.WebContentsView).webContents?.id === id)
                return clip.getBounds().x + child.getBounds().x
            }
          }
          return null
        }, id),
      )
      .toBe(left)
    await expect(page.locator('video.page-layer')).toHaveCount(0)
  } finally {
    await win.dispose()
  }
}
