import type { WebContents } from 'electron'
import { webURL } from '../shared/webURL'

const invalid = 'This page or its frames changed. Choose the extension again.'

export function requestedTab(details: unknown) {
  const id = (details as { tabId?: unknown } | null)?.tabId
  if (
    !details ||
    typeof details !== 'object' ||
    Array.isArray(details) ||
    Object.keys(details).length !== 1 ||
    !Object.hasOwn(details, 'tabId') ||
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id < 1
  )
    throw Error('Expected the ID of the active web tab.')
  return id
}

// Electron has no per-frame filter for MHTML. Keep the entire document
// within the origin on the confirmation, including inherited blank frames.
export function checkArchiveFrames(guest: WebContents, origin: string) {
  if (
    guest.mainFrame.framesInSubtree.some(
      (frame) =>
        frame.isDestroyed() ||
        frame.detached ||
        frame.origin !== origin ||
        (webURL(frame.url)?.origin !== origin && !['about:blank', 'about:srcdoc'].includes(frame.url)),
    )
  )
    throw Error('This page contains a frame that cannot be shared with the extension.')
}

export async function archivePage(guest: WebContents, origin: string, current: () => boolean) {
  if (guest.isDestroyed() || !current()) throw Error(invalid)
  checkArchiveFrames(guest, origin)
  const client = guest.debugger
  if (client.isAttached() || guest.isDevToolsOpened())
    throw Error('Close Developer Tools before saving the page.')
  // Use Chromium's in-memory snapshot. No recoverable archive on disk, no
  // filesystem path to the extension and no debugger commands from it.
  let interrupted = false
  let attached = false
  const stop = () => {
    interrupted = true
  }
  const detached = () => {
    attached = false
    stop()
  }
  guest.on('did-start-navigation', stop)
  // A subframe may have started loading before the user answered.
  guest.on('did-frame-navigate', stop)
  guest.on('frame-created', stop)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    client.attach()
    attached = true
    client.once('detach', detached)
    const snapshot: unknown = await Promise.race([
      client.sendCommand('Page.captureSnapshot', { format: 'mhtml' }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Saving the page took too long.')), 30_000)
      }),
    ])
    if (interrupted || guest.isDestroyed() || !current()) throw Error(invalid)
    checkArchiveFrames(guest, origin)
    const data = (snapshot as { data?: unknown })?.data
    if (typeof data !== 'string' || !data.length) throw Error('No page archive is available.')
    if (Buffer.byteLength(data) > 32 * 1024 * 1024) throw Error('This page archive is too large.')
    return data
  } finally {
    clearTimeout(timer)
    guest.off('did-start-navigation', stop)
    guest.off('did-frame-navigate', stop)
    guest.off('frame-created', stop)
    client.off('detach', detached)
    if (attached && !guest.isDestroyed() && client.isAttached()) client.detach()
  }
}
