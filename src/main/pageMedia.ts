import {
  nativeImage,
  clipboard,
  ClipboardItem,
  type ContextMenuParams,
  type WebContents,
} from 'electron'
import type { Box } from '../shared/capture'
import { send, type WindowContext } from './windows'
import { saveFile } from './files'

type Operation =
  | 'capture'
  | 'copyImage'
  | 'inspect'
  | 'controls'
  | 'loop'
  | 'pip'
  | 'copyFrame'
  | 'saveFrame'
  | 'saveImage'
  | 'ltr'
  | 'rtl'
  | 'auto'

// Electron's native event coordinates differ between Cocoa and Aura.
// Keep the actual DOM target of a trusted right click in a separate world.
// The page cannot create a trusted event or inspect this weak reference.
function recordTarget() {
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted) return
      const node = e.composedPath().find((n): n is Element => n instanceof Element)
      if (node)
        Reflect.set(globalThis, 'arcMenuTarget', { node: new WeakRef(node), x: e.clientX, y: e.clientY })
    },
    true,
  )
}
export function watchMenuTarget(guest: WebContents) {
  guest.on('dom-ready', () => {
    if (!guest.isDestroyed())
      void guest
        .executeJavaScriptInIsolatedWorld(218, [{ code: '(' + recordTarget.toString() + ')()' }])
        .catch(() => {})
  })
}

async function operateAt(op: Operation, x: number, y: number) {
  const hit = Reflect.get(globalThis, 'arcMenuTarget') as
    { node: WeakRef<Element>; x: number; y: number } | undefined
  if (op === 'copyFrame' || op === 'inspect') return { point: { x: hit?.x ?? x, y: hit?.y ?? y } }
  let element = hit ? hit.node.deref() : document.elementFromPoint(x, y)
  if (!element?.isConnected) return
  while (!hit && element?.shadowRoot) {
    const inner = element.shadowRoot.elementFromPoint(x, y)
    if (!inner || inner === element) break
    element = inner
  }
  if (!element) return
  if (op === 'ltr' || op === 'rtl' || op === 'auto') {
    const field = element.closest('textarea,input,[contenteditable]')
    if (field instanceof HTMLElement) field.dir = op
    return true
  }
  if (element instanceof HTMLMediaElement) {
    if (op === 'loop') {
      element.loop = !element.loop
      return true
    }
    if (op === 'controls') {
      element.controls = !element.controls
      return true
    }
    if (op === 'pip' && element instanceof HTMLVideoElement) {
      if (document.pictureInPictureElement === element) await document.exitPictureInPicture()
      else await element.requestPictureInPicture()
      return true
    }
  }
  if (!(
    element instanceof HTMLImageElement ||
    element instanceof HTMLVideoElement ||
    element instanceof HTMLCanvasElement
  ))
    return
  const rect = element.getBoundingClientRect()
  const left = Math.max(0, rect.x),
    top = Math.max(0, rect.y)
  const box = {
    x: left / innerWidth,
    y: top / innerHeight,
    width: (Math.min(innerWidth, rect.right) - left) / innerWidth,
    height: (Math.min(innerHeight, rect.bottom) - top) / innerHeight,
  }
  if (box.width <= 0 || box.height <= 0) return
  if (op === 'capture') return { box }
  // Preserve the original frame at its decoded resolution when possible.
  const width =
    element instanceof HTMLVideoElement
      ? element.videoWidth
      : element instanceof HTMLImageElement
        ? element.naturalWidth
        : element.width
  const height =
    element instanceof HTMLVideoElement
      ? element.videoHeight
      : element instanceof HTMLImageElement
        ? element.naturalHeight
        : element.height
  if (width && height && width * height <= 16_000_000 && Math.max(width, height) <= 8192) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    try {
      const graphics = canvas.getContext('2d')
      if (graphics) {
        graphics.drawImage(element, 0, 0, width, height)
        return { box, data: canvas.toDataURL('image/png') }
      }
    } catch {
      /* Cross-origin media can only be captured as displayed. */
    }
  }
  return { box }
}

export function mediaAction(ctx: WindowContext, guest: WebContents, p: ContextMenuParams) {
  const documentURL = guest.getURL()
  return (op: Operation) => async () => {
    const valid = () =>
      !guest.isDestroyed() && !ctx.window.isDestroyed() && guest.getURL() === documentURL
    if (!valid()) return
    try {
      // Chromium reports the point in the embedding window's coordinates.
      // Resolve the current pane, including the toolbar and split offsets.
      const selector = 'webview[data-guest-id="' + guest.id + '"]'
      const bounds: Box | undefined = await ctx.window.webContents.executeJavaScriptInIsolatedWorld(
        218,
        [
          {
            code:
              'document.querySelector(' +
              JSON.stringify(selector) +
              ')?.getBoundingClientRect().toJSON()',
          },
        ],
      )
      if (!bounds || !valid()) return
      const x = Math.round(p.x - bounds.x),
        y = Math.round(p.y - bounds.y)
      const zoom = guest.getZoomFactor()
      const point = [op, x / zoom, y / zoom]
      const code = '(' + operateAt.toString() + ')(...' + JSON.stringify(point) + ')'
      const result:
        { box: Box; data?: string } | { point: { x: number; y: number } } | true | undefined =
        await guest.executeJavaScriptInIsolatedWorld(218, [{ code }], true)
      if (!valid() || result === true) return
      if (!result) throw Error('Media is no longer visible.')
      if ('point' in result) {
        const a = Math.round(result.point.x * zoom),
          b = Math.round(result.point.y * zoom)
        if (op === 'copyFrame') return guest.copyVideoFrameAt(a, b)
        return guest.inspectElement(a, b)
      }
      const { box, data } = result
      if (op === 'capture') {
        send(ctx, 'context', { action: 'captureImage', id: guest.id, link: documentURL, box })
        return
      }
      const image = data ? nativeImage.createFromDataURL(data) : await guest.capturePage()
      if (!valid() || image.isEmpty()) return
      const size = image.getSize()
      const frame = data
        ? image
        : image.crop({
            x: Math.round(box.x * size.width),
            y: Math.round(box.y * size.height),
            width: Math.round(box.width * size.width),
            height: Math.round(box.height * size.height),
          })
      if (op === 'copyImage')
        await clipboard.write([
          new ClipboardItem({
            'image/png': new Blob([new Uint8Array(frame.toPNG())], { type: 'image/png' }),
          }),
        ])
      else
        await saveFile(ctx, {
          name: op === 'saveFrame' ? 'Video Frame.png' : 'Image.png',
          data: frame.toPNG(),
        })
    } catch {
      if (valid()) send(ctx, 'toast', 'This action isn’t available for that element.')
    }
  }
}
