import type { Desktop } from './browser'

export async function withSyntheticLocation(d: Desktop, task: () => Promise<void>) {
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  // No location provider is required. The fixture has a synthetic position
  // and asks only for the denial result.
  await d.app.evaluate(async ({ webContents }, id) => {
    const view = webContents.fromId(id)!
    view.debugger.attach()
    await view.debugger.sendCommand('Emulation.setGeolocationOverride', {
      latitude: 0,
      longitude: 0,
      accuracy: 10,
    })
  }, id)
  try {
    await task()
  } finally {
    await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.debugger.detach(), id)
  }
}
