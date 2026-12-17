// Runs in the guest's isolated world. Do not expose Electron, runtime state,
// filesystem paths, or application callbacks in the page's main world.
import './siteTheme'
import './tint'
import './translation'
import { permitsQuote, quoteSelection } from '../shared/quotes'
import { watchHistorySwipe } from '../shared/historySwipe'
import { ipcRenderer } from 'electron'
import type { MediaStatus } from '../shared/bridge'

let config = { optionLittle: true, pinned: false, shiftPeek: true, autoPip: true, visible: true }
let zapMode = false
let previousVideo: HTMLVideoElement | null = null
let autoEntered = false

const post = (type: string, value?: unknown) => ipcRenderer.sendToHost(type, value)

// Use the isolated world's Document implementation. A site's own
// exitFullscreen override cannot intercept browser controls.
const confirmExit = () => {
  if (!document.fullscreenElement) ipcRenderer.send('arc:player-left')
}
document.addEventListener('fullscreenchange', confirmExit, true)
ipcRenderer.on('leave-player', () => {
  if (document.fullscreenElement) void document.exitFullscreen().then(confirmExit, () => {})
  else confirmExit()
})

watchHistorySwipe(
  window,
  () => config.visible && !zapMode && !document.fullscreenElement,
  (distance, released) => post('history-swipe', { distance, released }),
)

// When a page enters element full screen, Chromium can put its view above
// the shell's five-point edge target. Report crossings from this isolated
// world without covering any part of the page with a click interceptor.
let floatingSidebar = false
let atLeft = false
ipcRenderer.on('floating-sidebar', (_, value) => {
  floatingSidebar = !!value
})
window.addEventListener(
  'pointermove',
  (e) => {
    if (!e.isTrusted || e.buttons || !config.visible || !innerWidth || !innerHeight) return
    const near = !!document.fullscreenElement && e.clientX < 10
    if (!floatingSidebar && !near && !atLeft) return
    atLeft = near
    post('edge-move', { x: e.clientX / innerWidth, y: e.clientY / innerHeight })
  },
  true,
)
let hadHighlight = false
let checkingSelection = false
function changedSelection() {
  if (checkingSelection) return
  checkingSelection = true
  requestAnimationFrame(() => {
    checkingSelection = false
    const active = permitsQuote(location.href) && !!quoteSelection()
    if (hadHighlight === active) return
    hadHighlight = active
    post('highlight', active)
  })
}
document.addEventListener('selectionchange', changedSelection)
document.addEventListener('focusin', changedSelection)
window.addEventListener('pageshow', changedSelection)

function linkIn(event: MouseEvent) {
  return event
    .composedPath()
    .find(
      (el): el is HTMLAnchorElement =>
        el instanceof HTMLAnchorElement && !!el.href && !el.hasAttribute('download'),
    )
}

function handleLink(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented || event.button > 1 || zapMode) return
  const link = linkIn(event)
  if (!link || !['https:', 'http:'].includes(link.protocol)) return
  const modified = event.metaKey || event.ctrlKey
  const where =
    modified && event.altKey && config.optionLittle
      ? 'little'
      : modified || event.button === 1
        ? event.shiftKey
          ? 'foreground'
          : 'background'
        : event.shiftKey && config.shiftPeek
          ? 'peek'
          : event.altKey
            ? 'split'
            : config.pinned && link.target.toLowerCase() === '_blank'
              ? 'peek'
              : config.pinned && link.hostname !== location.hostname
                ? 'check'
                : null
  if (!where) return
  event.preventDefault()
  event.stopImmediatePropagation()
  const box = link.getBoundingClientRect()
  const x = Math.max(0, box.left)
  const y = Math.max(0, box.top)
  const width = Math.min(innerWidth, box.right) - x
  const height = Math.min(innerHeight, box.bottom) - y
  const rect = width > 0 && height > 0 ? { x, y, width, height } : undefined
  post('link', { url: link.href, where, rect })
}
window.addEventListener('click', handleLink, true)
window.addEventListener('auxclick', handleLink, true)
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.isTrusted) post('engage')
  },
  true,
)

function currentMedia() {
  const list = [...document.querySelectorAll<HTMLMediaElement>('video, audio')]
  return (
    list.find((item) => !item.paused && !item.ended) ??
    list.find((item) => item.currentTime > 0 && !item.ended)
  )
}

function mediaStatus() {
  const el = currentMedia()
  if (!el) return post('media', null)
  const meta = navigator.mediaSession?.metadata
  const state: MediaStatus = {
    playing: !el.paused,
    video: el instanceof HTMLVideoElement && el.videoWidth > 0,
    position: el.currentTime,
    duration: Number.isFinite(el.duration) ? el.duration : 0,
    title: (meta?.title || document.title).slice(0, 180),
    artist: (meta?.artist || '').slice(0, 180),
    pip: !!document.pictureInPictureElement,
  }
  post('media', state)
}

let timer: ReturnType<typeof setInterval> | undefined
for (const event of ['play', 'pause', 'ended', 'enterpictureinpicture', 'leavepictureinpicture']) {
  document.addEventListener(
    event,
    () => {
      mediaStatus()
      clearInterval(timer)
      if (!currentMedia()?.paused && currentMedia()) timer = setInterval(mediaStatus, 1000)
    },
    true,
  )
}

async function pip(auto: boolean) {
  try {
    if (document.pictureInPictureElement) {
      if (!auto || autoEntered) await document.exitPictureInPicture()
      autoEntered = false
      return
    }
    const el = currentMedia()
    if (
      el instanceof HTMLVideoElement &&
      el.videoWidth &&
      !el.disablePictureInPicture &&
      document.pictureInPictureEnabled
    ) {
      previousVideo = el
      await el.requestPictureInPicture()
      autoEntered = auto
    }
  } catch {
    if (!auto) post('notice', 'Picture in Picture is unavailable on this page.')
  }
}

ipcRenderer.on('configure', (_, next: typeof config) => {
  const wasVisible = config.visible
  config = next
  if (
    wasVisible &&
    !next.visible &&
    next.autoPip &&
    !currentMedia()?.paused &&
    !document.pictureInPictureElement
  ) {
    void pip(true)
  }
  if (!wasVisible && next.visible && autoEntered && document.pictureInPictureElement === previousVideo)
    void pip(true)
})

ipcRenderer.on('playback', (_, action: string, value?: number) => {
  const item = currentMedia()
  if (!item) return
  if (action === 'pip') void pip(false)
  if (action === 'play') void item.play().catch(() => post('notice', 'Open the tab to resume playback.'))
  if (action === 'pause') item.pause()
  if (action === 'seek' && Number.isFinite(value)) item.currentTime = value!
  if (action === 'forward' || action === 'back') item.currentTime += action === 'forward' ? 10 : -10
  mediaStatus()
})

function cssPath(element: Element) {
  const selectors: string[] = []
  for (
    let current: Element | null = element;
    current && current !== document.documentElement;
    current = current.parentElement
  ) {
    if (current.id) {
      selectors.unshift('#' + CSS.escape(current.id))
      break
    }
    const tag = CSS.escape(current.localName)
    const siblings = current.parentElement
      ? [...current.parentElement.children].filter((s) => s.localName === current!.localName)
      : []
    const index = siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(current) + 1) + ')' : ''
    selectors.unshift(tag + index)
  }
  return selectors.join(' > ')
}

let highlight: HTMLDivElement | null = null
function selectTarget(e: MouseEvent) {
  if (!zapMode || !(e.target instanceof Element) || !e.isTrusted) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (e.type === 'click') {
    const path = cssPath(e.target)
    if (path)
      post('zap', {
        path,
        related: e.target.classList.length
          ? e.target.localName + '.' + CSS.escape(e.target.classList[0])
          : undefined,
      })
    setZap(false)
    return
  }
  if (highlight) {
    const { x, y, width, height } = e.target.getBoundingClientRect()
    Object.assign(highlight.style, {
      left: x + 'px',
      top: y + 'px',
      width: width + 'px',
      height: height + 'px',
    })
  }
}
function setZap(active: boolean) {
  zapMode = active
  highlight?.remove()
  highlight = null
  if (active) {
    highlight = document.createElement('div')
    highlight.style.cssText =
      'position:fixed;pointer-events:none;background:#ff6b3540;border:2px solid #ff521d;border-radius:5px;z-index:2147483647;box-sizing:border-box;'
    document.documentElement.append(highlight)
  }
}
ipcRenderer.on('zap', (_, active: boolean) => setZap(active))
window.addEventListener('mousemove', selectTarget, true)
window.addEventListener('click', selectTarget, true)
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape' && zapMode) {
      setZap(false)
      post('zap', '')
    }
  },
  true,
)

window.addEventListener('DOMContentLoaded', () => {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content
  const color = meta || getComputedStyle(document.body || document.documentElement).backgroundColor
  if (/^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\))$/i.test(color)) post('page-color', color)
})

// Capture hit testing stays in the isolated guest. Only normalized rectangles
// cross the boundary, and the overlay uses the page's original rendered pixels.
import { boxFor, scaleBox, scoreBox, type Box, type Point } from '../shared/capture'
ipcRenderer.on('capture-hit', (_, point: Point) => {
  const x = point.x * innerWidth,
    y = point.y * innerHeight
  let high = 0
  let selected: Box | undefined
  for (const element of document.elementsFromPoint(x, y)) {
    if (element === document.body || element === document.documentElement) continue
    const box = element.getBoundingClientRect()
    const score = scoreBox(
      box,
      innerWidth,
      innerHeight,
      element.tagName,
      getComputedStyle(element).display,
    )
    if (score >= high) {
      selected = scaleBox(box, 1 / innerWidth, 1 / innerHeight)
      high = score
    }
  }
  post('capture-target', selected)
})

let captureStart: Point | undefined
window.addEventListener(
  'pointerdown',
  (e) => {
    captureStart =
      e.isTrusted && e.button === 0 && (e.metaKey || e.ctrlKey) && e.shiftKey
        ? { x: e.clientX, y: e.clientY }
        : undefined
  },
  true,
)
window.addEventListener('pointercancel', () => {
  captureStart = undefined
})
window.addEventListener(
  'pointerup',
  (e) => {
    if (!captureStart || !e.isTrusted) return
    const box = boxFor(captureStart, { x: e.clientX, y: e.clientY })
    captureStart = undefined
    if (box.width < 6 || box.height < 6) return
    e.preventDefault()
    e.stopImmediatePropagation()
    window.getSelection()?.removeAllRanges()
    post('capture-gesture', scaleBox(box, 1 / innerWidth, 1 / innerHeight))
  },
  true,
)

// Retain the document scroll offset on tab suspension, without reading
// form values, document text, or the page's JavaScript history state.
function reportPosition() {
  ipcRenderer.send('arc:position', { left: scrollX, top: scrollY })
}
document.addEventListener('scrollend', reportPosition)
ipcRenderer.once('resume-scroll', (_, position: { left: number; top: number }) => {
  if (history.scrollRestoration === 'manual' || scrollY || scrollX) return
  window.scrollTo({ ...position, behavior: 'instant' })
})
// Signal the time of a native form edit so a window handoff can wait for
// Chromium's own history update. Never read or transmit the field value.
let lastEdit = 0
document.addEventListener(
  'input',
  (e) => {
    if (
      !e.isTrusted ||
      !(
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
    )
      return
    const now = Date.now()
    if (now - lastEdit < 100) return
    lastEdit = now
    ipcRenderer.send('arc:edited')
  },
  true,
)
