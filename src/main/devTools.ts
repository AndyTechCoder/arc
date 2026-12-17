import type { WebContents } from 'electron'

type Action = 'devtools' | 'console' | 'network' | 'inspect'

// Run fixed commands only in Chromium's own tools, never in the page.
async function show(guest: WebContents, action: Action) {
  if (guest.isDestroyed() || action === 'devtools') return
  const tools = guest.devToolsWebContents
  if (!tools || tools.isDestroyed()) return
  const command =
    action === 'inspect'
      ? 'DevToolsAPI.enterInspectElementMode()'
      : action === 'network'
        ? 'DevToolsAPI.showPanel("network")'
        : 'DevToolsAPI.showPanel("console")'
  await tools.executeJavaScript(command).catch(() => {})
}

export async function developerTools(guest: WebContents, action: Action, native: boolean) {
  if (!guest.isDevToolsOpened()) {
    guest.once('devtools-opened', () => void show(guest, action))
    // A WebContentsView hosts Chromium's dock and the inspected page
    // together. Let the frontend restore its own side, width and device
    // toolbar. A legacy webview can only host floating tools.
    if (native) guest.openDevTools()
    else guest.openDevTools({ mode: 'detach' })
    return
  }
  const tools = guest.devToolsWebContents
  if (!tools || tools.isDestroyed()) return
  // Chromium's DevToolsWindow::ToggleDevToolsWindow closes a docked
  // inspector and activates a floating one. Inspect forces it open.
  if (action !== 'inspect') {
    const docked =
      native &&
      (await tools
        .executeJavaScript("!!document.body?.matches('.left, .right, .bottom')")
        .catch(() => false))
    if (guest.isDestroyed() || tools.isDestroyed() || guest.devToolsWebContents !== tools) return
    if (docked || (!native && action === 'devtools')) {
      guest.closeDevTools()
      return
    }
  }
  tools.focus()
  await show(guest, action)
}
