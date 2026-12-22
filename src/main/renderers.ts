import { webContents, type WebContents } from 'electron'

// A process shared by frames from different tabs cannot be attributed
// to one of them. Use the same ownership rule for Task Manager and
// automatic background suspension.
export function rendererProcesses() {
  const sole = new Map<number, WebContents | null>()
  const pages = new Map<number, WebContents[]>()
  let complete = true
  for (const guest of webContents.getAllWebContents()) {
    if (guest.isDestroyed() || guest.isCrashed()) continue
    try {
      const pid = guest.getOSProcessId()
      if (pid <= 0) continue
      const group = pages.get(pid) ?? []
      group.push(guest)
      pages.set(pid, group)
      for (const frame of guest.mainFrame.framesInSubtree) {
        if (frame.detached) continue
        const processId = frame.osProcessId
        // An embedded webview is listed both under the browser frame and
        // under its own contents. Count its real owner only once.
        const owner = webContents.fromFrame(frame) ?? null
        const prior = sole.get(processId)
        if (prior === undefined) sole.set(processId, owner)
        else if (prior !== owner) sole.set(processId, null)
      }
    } catch {
      // A disappearing frame cannot supply a reliable process owner.
      // Wait for a complete sample before acting on any tab.
      complete = false
    }
  }
  return { sole, pages, complete }
}
