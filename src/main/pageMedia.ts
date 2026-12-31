import { confirmCopy } from './pageClipboard'
import {
  nativeImage,
  clipboard,
  ClipboardItem,
  type ContextMenuParams,
  type WebContents,
} from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { shadowMedia, isFloating } from '../shared/shadowMedia'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'
import { documentViewport } from '../shared/pageViewport'
import { pixelCrop, type Box } from '../shared/capture'
import { send, whenMainCommit, type WindowContext } from './windows'
import { saveFile } from './files'
import { menuFrame } from './menuFrame'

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
const hasPlayed = new WeakSet<WebContents>()
export function watchPageMedia(guest: WebContents) {
  // Electron observes playback even when play/playing events stop at a
  // component's shadow boundary. No site data crosses this channel.
  guest.on('media-started-playing', () => {
    if (guest.isDestroyed()) return
    hasPlayed.add(guest)
    guest.send('arc:playback-started')
  })
  whenMainCommit(guest, () => {
    hasPlayed.delete(guest)
  })
  guest.on('dom-ready', () => {
    if (!guest.isDestroyed())
      void guest
        .executeJavaScriptInIsolatedWorld(218, [{ code: '(' + recordTarget.toString() + ')()' }])
        .catch(() => {})
  })
}

// The element attribute is a hint about the site's own controls. Arc's
// player follows the user's setting, subject to the document's Permissions
// Policy. Blink exits PiP when the attribute returns, so restore its exact
// value on exit (or on a rejected request), never across a page of videos.
async function requestVideo(video: HTMLVideoElement) {
  if (!video.ownerDocument.pictureInPictureEnabled) throw Error('Picture in Picture is unavailable')
  const name = 'disablepictureinpicture'
  const value = video.getAttribute(name)
  if (value === null) return video.requestPictureInPicture()
  const restore = (event?: Event) => {
    if (event && !event.isTrusted) return
    video.removeEventListener('leavepictureinpicture', restore, true)
    if (!video.hasAttribute(name)) video.setAttribute(name, value)
  }
  video.addEventListener('leavepictureinpicture', restore, true)
  video.removeAttribute(name)
  try {
    return await video.requestPictureInPicture()
  } catch (error) {
    restore()
    throw error
  }
}

async function operateAt(
  request: typeof requestVideo,
  floating: typeof isFloating,
  view: ReturnType<typeof documentViewport>,
  op: Operation,
  x: number,
  y: number,
  embedded = false,
) {
  if (embedded) {
    x = view.x + x * view.width
    y = view.y + y * view.height
  } else {
    x = view.x + x / view.scale
    y = view.y + y / view.scale
  }
  const hit = (embedded ? undefined : Reflect.get(globalThis, 'arcMenuTarget')) as
    { node: WeakRef<Element>; x: number; y: number } | undefined
  if (op === 'copyFrame' || op === 'inspect')
    return {
      point: { x: ((hit?.x ?? x) - view.x) * view.scale, y: ((hit?.y ?? y) - view.y) * view.scale },
    }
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
      if (floating(element)) await document.exitPictureInPicture()
      else await request(element)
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
  const left = Math.max(view.x, rect.x),
    top = Math.max(view.y, rect.y)
  const box = {
    x: (left - view.x) / view.width,
    y: (top - view.y) / view.height,
    width: (Math.min(view.x + view.width, rect.right) - left) / view.width,
    height: (Math.min(view.y + view.height, rect.bottom) - top) / view.height,
  }
  if (box.width <= 0 || box.height <= 0) return
  if (op === 'capture' || embedded) return { box }
  if (op === 'copyImage' && element instanceof HTMLImageElement) {
    // Chromium can copy the decoded original, including cross-origin
    // pictures. Do not send a stale menu click to a different element.
    const cx = hit?.x ?? x,
      cy = hit?.y ?? y
    let visible = document.elementFromPoint(cx, cy)
    while (visible?.shadowRoot) {
      const inner = visible.shadowRoot.elementFromPoint(cx, cy)
      if (!inner || inner === visible) break
      visible = inner
    }
    if (visible !== element || !element.complete || !element.naturalWidth) return
    // Chromium can put only HTML on the clipboard for SVGs. Keep the
    // renderer’s PNG path for vectors and self-contained local images.
    const source = element.currentSrc
    if (/^https?:/i.test(source) && !/\.svgz?([?#]|$)/i.test(source))
      return {
        point: { x: (cx - view.x) * view.scale, y: (cy - view.y) * view.scale },
        image: source,
      }
  }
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
  const top = guest.mainFrame
  const frame = p.frame
  const embedded = frame !== top
  const frameURL = frame?.url
  return (op: Operation) => async () => {
    const valid = () =>
      !guest.isDestroyed() &&
      !ctx.window.isDestroyed() &&
      guest.mainFrame === top &&
      guest.getURL() === documentURL &&
      frame &&
      !frame.isDestroyed() &&
      !frame.detached &&
      frame.top === top &&
      p.frame === frame &&
      frame.url === frameURL
    if (!frame || !valid()) return
    try {
      // Use the frame Chromium identified at menu time. A right click in
      // an iframe doesn't update the isolated main-document hit target.
      if (embedded && op === 'inspect') return guest.inspectElement(p.x, p.y)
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
      if (embedded && (op === 'capture' || op === 'copyImage' || op === 'saveImage')) {
        // A newly navigated child can receive a context click while the
        // parent compositor still shows the previous document. Keep the
        // live view visible for a paint before projecting the image box.
        // Never crop that older frame if the tab stops drawing.
        guest.invalidate()
        const ready = await Promise.race([
          guest.executeJavaScriptInIsolatedWorld(218, [
            {
              code: 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
            },
          ]),
          wait(1000, false, { ref: false }),
        ])
        if (!valid()) return
        if (!ready) {
          send(ctx, 'toast', 'The page is still drawing. Try again.')
          return
        }
      }
      const zoom = guest.getZoomFactor()
      const layout = { width: Math.round(bounds.width) / zoom, height: Math.round(bounds.height) / zoom }
      const target = embedded ? await menuFrame(guest, frame, p, bounds, layout) : undefined
      if (!valid()) return
      const point = target ? [op, target.point.x, target.point.y, true] : [op, p.x / zoom, p.y / zoom]
      const code = `(${operateAt.toString()})(${requestVideo.toString()},${isFloating.toString()},(${documentViewport.toString()})(${JSON.stringify(target?.layout ?? layout)}),...${JSON.stringify(point)})`
      const result = target
        ? await frame.executeJavaScript(code, op === 'pip')
        : await guest.executeJavaScriptInIsolatedWorld(218, [{ code }], true)
      if (!valid() || result === true) return
      if (!result || typeof result !== 'object') throw Error('Media is no longer visible.')
      if ('point' in result && (op === 'copyFrame' || op === 'inspect' || op === 'copyImage')) {
        const { x, y } = result.point
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return
        const a = Math.round(x * zoom),
          b = Math.round(y * zoom)
        if (op === 'copyImage') {
          if (embedded || !('image' in result) || (p.srcURL && result.image !== p.srcURL)) return
          return guest.copyImageAt(a, b)
        }
        if (op === 'copyFrame') {
          frame.copyVideoFrameAt(a, b)
          return confirmCopy(ctx, guest, 'Video frame copied')
        }
        return guest.inspectElement(a, b)
      }
      if (!['capture', 'copyImage', 'saveFrame', 'saveImage'].includes(op)) return
      const box: Box = target ? target.mediaBox(result.box) : result.box
      const data: string | undefined = target ? undefined : result.data
      if (op === 'capture') {
        send(ctx, 'context', { action: 'captureImage', id: guest.id, link: documentURL, box })
        return
      }
      const image = data ? nativeImage.createFromDataURL(data) : await guest.capturePage()
      if (!valid() || image.isEmpty()) return
      const size = image.getSize()
      const raster = data ? image : image.crop(pixelCrop(box, size))
      if (op === 'copyImage') {
        if (raster.isEmpty()) throw Error('Image is no longer available.')
        try {
          await clipboard.write([
            new ClipboardItem({
              'image/png': new Blob([new Uint8Array(raster.toPNG())], { type: 'image/png' }),
            }),
          ])
        } catch {
          if (valid()) send(ctx, 'toast', 'Couldn’t copy to the clipboard.')
        }
      } else
        await saveFile(ctx, {
          name: op === 'saveFrame' ? 'Video Frame.png' : 'Image.png',
          data: raster.toPNG(),
        })
    } catch {
      if (valid()) send(ctx, 'toast', 'This action isn’t available for that element.')
    }
  }
}

type PictureAction = 'toggle' | 'leave' | 'return' | 'eligible'
const operations = new WeakMap<WebContents, Promise<boolean>>()

// Run these DOM actions in a separate world. Closing a manually opened
// video belongs to its user, so tab return only exits an automatic one.
async function videoAction(
  request: typeof requestVideo,
  documents: typeof sameOriginDocuments,
  inside: typeof shadowMedia | undefined,
  floating: typeof isFloating,
  action: PictureAction,
  url: string,
  windowSwitch: boolean,
) {
  if (location.href !== url) return false
  const key = 'arcAutomaticVideo'
  const previous = Reflect.get(globalThis, key) as WeakRef<HTMLVideoElement> | undefined
  if (action === 'return') {
    const item = previous?.deref()
    Reflect.deleteProperty(globalThis, key)
    if (!item || !floating(item)) return false
    await item.ownerDocument.exitPictureInPicture()
    return true
  }
  const owners = documents()
  const current = owners.find((owner) => owner.pictureInPictureElement)
  if (current) {
    if (action !== 'toggle') return false
    await current.exitPictureInPicture()
    return true
  }
  const allowed = owners.filter((owner) => owner.pictureInPictureEnabled)
  // Never float a camera, screen share or other live capture over a
  // different application. Recheck after the eligibility probe, too.
  const eligible = (el: HTMLVideoElement) =>
    !el.ended && el.videoWidth > 0 && (!windowSwitch || !el.srcObject)
  const long = (el: HTMLVideoElement) => el.duration > 5 || !Number.isFinite(el.duration)
  const videos = allowed.flatMap((owner) => Array.from(owner.querySelectorAll('video'))).filter(eligible)
  // Ordinary page switches and ordinary videos don't need a shadow walk.
  if (inside && !videos.some((el) => !el.paused && long(el))) {
    for (const media of inside(allowed)) {
      if (media.localName === 'video' && eligible(media as HTMLVideoElement))
        videos.push(media as HTMLVideoElement)
    }
  }
  // Ignore short loops when leaving a page. An explicit command should still
  // work on a short clip the user opened, including a movie from Finder.
  const substantial = videos.filter(long)
  const item =
    substantial.find((el) => !el.paused) ??
    (action === 'toggle'
      ? (videos.find((el) => !el.paused) ??
        substantial.find((el) => el.currentTime > 0) ??
        videos.find((el) => el.currentTime > 0))
      : undefined)
  if (!item) return false
  if (action === 'eligible') return true
  await request(item)
  if (action === 'leave') {
    // A site may already have exited during enterpictureinpicture.
    if (!floating(item)) return false
    const automatic = new WeakRef(item)
    Reflect.set(globalThis, key, automatic)
    // The last episode can leave a stale PiP element without delivering
    // leavepictureinpicture. Release only our own discarded player. A
    // detached video that is still playing and a source swap in a live
    // element both remain valid.
    const discarded = () => {
      if (Reflect.get(globalThis, key) !== automatic || !floating(item) || item.isConnected) return
      if (!item.ended && (item.readyState || item.srcObject || item.currentSrc)) return
      void item.ownerDocument.exitPictureInPicture().catch(() => {})
    }
    item.addEventListener('emptied', discarded)
    item.addEventListener('ended', discarded)
    // Douyin closes the entire viewer when the video element reports
    // an exit. Only intercept the exit of our own automatic session,
    // after the player and its attributes are restored.
    const keepViewer =
      item.ownerDocument === document &&
      (location.origin === 'https://www.douyin.com' || location.origin === 'https://douyin.com')
    const exited = (event: Event) => {
      if (!event.isTrusted || event.target !== item) return
      item.removeEventListener('leavepictureinpicture', exited, true)
      item.removeEventListener('emptied', discarded)
      item.removeEventListener('ended', discarded)
      if (Reflect.get(globalThis, key) === automatic) Reflect.deleteProperty(globalThis, key)
      if (keepViewer) event.stopImmediatePropagation()
    }
    item.addEventListener('leavepictureinpicture', exited, true)
  }
  return true
}

// The browser gets the gesture when switching tabs. The video page's
// previous click has usually expired. Check eligibility without activation
// and only invoke PiP for the same document in that guest.
export function picture(
  guest: WebContents,
  action: Exclude<PictureAction, 'eligible'>,
  covered?: () => boolean,
) {
  const url = guest.getURL()
  async function run(op: PictureAction) {
    if (guest.isDestroyed() || guest.getURL() !== url || guest.isLoadingMainFrame()) return false
    const scan = op === 'toggle' || hasPlayed.has(guest) ? shadowMedia.toString() : 'undefined'
    const code = `(${videoAction.toString()})(${requestVideo.toString()},${sameOriginDocuments.toString()},${scan},${isFloating.toString()},...${JSON.stringify([op, url, !!covered])})`
    return (
      (await guest.executeJavaScriptInIsolatedWorld(
        218,
        [{ code }],
        op === 'toggle' || op === 'leave',
      )) === true
    )
  }
  const prior = operations.get(guest)
  if (action === 'return' && !prior) return Promise.resolve(false)
  const next: Promise<boolean> = (prior ?? Promise.resolve(false))
    .then(async (active) => {
      if (action === 'leave') {
        // The user can return to this tab while its renderer is still
        // answering, or while a previous change is finishing. A newer
        // intent owns the player. Never activate a page on a stale reply.
        if (operations.get(guest) !== next || !(await run('eligible'))) return false
        if (operations.get(guest) !== next || (covered && !covered())) return false
      }
      if (action === 'return' && !active) return false
      return run(action)
    })
    .catch(() => false)
  operations.set(guest, next)
  void next.then((active) => {
    if (operations.get(guest) === next && (!active || action !== 'leave')) operations.delete(guest)
  })
  return next
}
