import { contextBridge, ipcRenderer } from 'electron'
import { invokeSession, readSession } from './mediaSession'

let installed = false
let live = false
let ready = false
export function reportCallPicture(capturing: boolean, available: boolean) {
  if (!installed || (capturing === live && available === ready)) return
  live = capturing
  ready = available
  ipcRenderer.send('arc:call-availability', live, ready)
}

type Options = {
  width?: number
  height?: number
  disallowReturnToOpener?: boolean
  preferInitialWindowPlacement?: boolean
}

// Chromium exposes Document Picture in Picture here. Electron 45 cannot
// attach the "other" disposition to a window. Ask for a same-origin
// blank child using Electron's supported popup path. The document, nodes,
// events and listeners stay entirely in the page's own world.
function install(book: (w: number, h: number, back: boolean, initial: boolean) => string) {
  const api = Reflect.get(window, 'documentPictureInPicture') as EventTarget
  if (!api) return
  const open = window.open.bind(window)
  const eventClass = Reflect.get(window, 'DocumentPictureInPictureEvent')
  let current: Window | null = null
  async function requestWindow(this: EventTarget, options: Options = {}) {
    if (this !== api) throw new TypeError('Illegal invocation')
    const w = Number(options?.width ?? 0)
    const h = Number(options?.height ?? 0)
    if (![w, h].every((v) => Number.isFinite(v) && v >= 0) || !!w !== !!h)
      throw new RangeError('Specify both a width and a height, or neither.')
    const name = book(w, h, !options?.disallowReturnToOpener, !!options?.preferInitialWindowPlacement)
    if (!name) throw new DOMException('Picture in Picture requires a user gesture.', 'NotAllowedError')
    const child = open('about:blank', name, 'popup,width=384,height=240')
    if (!child) throw new DOMException('Picture in Picture is unavailable.', 'NotAllowedError')
    current = child
    const event = eventClass
      ? new eventClass('enter', { window: child })
      : Object.assign(new Event('enter'), { window: child })
    api.dispatchEvent(event)
    return child
  }
  Object.defineProperties(api, {
    requestWindow: { value: requestWindow, writable: true, configurable: true },
    window: { get: () => (current && !current.closed ? current : null), configurable: true },
  })
}

if (
  window === window.top &&
  isSecureContext &&
  /^https?:$/.test(location.protocol) &&
  'documentPictureInPicture' in window
) {
  let opportunity: string | undefined
  const book = (width: number, height: number, back: boolean, initial: boolean) => {
    const id = opportunity
    opportunity = undefined
    if ((!id && !navigator.userActivation.isActive) || !document.pictureInPictureEnabled) return ''
    return ipcRenderer.sendSync('arc:document-picture', { width, height, back, initial }, id) as string
  }
  try {
    contextBridge.executeInMainWorld({ func: install, args: [book] })
    installed = true
    ipcRenderer.on('arc:call-picture', (_event, id: string) => {
      if (!document.pictureInPictureEnabled || !readSession().callPicture) return
      opportunity = id
      if (!invokeSession('enterpictureinpicture')) opportunity = undefined
      // An asynchronous handler can use its one chance for up to one second.
      // Main verifies visibility, identity, lifetime and live capture again.
      setTimeout(() => {
        if (opportunity === id) opportunity = undefined
      }, 1000)
    })
  } catch {
    // A non-configurable native implementation keeps its own behavior.
  }
}
