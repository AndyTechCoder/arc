import type { WebContents } from 'electron'

type Inspectors = Pick<
  typeof import('electron').webContents,
  'getFocusedWebContents' | 'getAllWebContents'
>

// A detached Chromium inspector is a native widget, not a BrowserWindow.
// With no focused application frame, route Close to its inspected contents.
export function closeFocusedInspector(webContents: Inspectors) {
  const focused = webContents.getFocusedWebContents()
  for (const page of webContents.getAllWebContents()) {
    if (page.isDestroyed() || !page.isDevToolsOpened()) continue
    const frontend = page.devToolsWebContents
    if (page.isDevToolsFocused() || (focused && focused === frontend)) {
      page.closeDevTools()
      return true
    }
  }
  return false
}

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

// A docking request can resize the page before Electron publishes the
// inspector's WebContents. Preserve the user's toggle until that same
// inspector is ready, and give it up if it closed in the meantime.
function openingFrontend(guest: WebContents) {
  return new Promise<WebContents | undefined>((resolve) => {
    const opened = () => finish(true)
    const cancel = () => finish(false)
    function finish(ready: boolean) {
      guest.off('devtools-opened', opened)
      guest.off('devtools-closed', cancel)
      guest.off('destroyed', cancel)
      resolve(ready && !guest.isDestroyed() ? (guest.devToolsWebContents ?? undefined) : undefined)
    }
    guest.once('devtools-opened', opened)
    guest.once('devtools-closed', cancel)
    guest.once('destroyed', cancel)
  })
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
  const tools = guest.devToolsWebContents ?? (await openingFrontend(guest))
  if (!tools || tools.isDestroyed() || guest.isDestroyed() || guest.devToolsWebContents !== tools) return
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
  // Focusing the RenderWidget alone can leave the detached window behind
  // the page. Let Chromium ask its native host to activate the widget.
  await tools.executeJavaScript('InspectorFrontendHost.bringToFront()').catch(() => {
    if (!tools.isDestroyed()) tools.focus()
  })
  await show(guest, action)
}
