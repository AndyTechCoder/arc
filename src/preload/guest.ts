import { sendGuestMessage } from './guestMessage'
// Runs in the guest's isolated world. Do not expose Electron, runtime state,
// filesystem paths, or application callbacks in the page's main world.
import { watchHoverLinks } from './linkHover'
import './siteTheme'
import { installPresentation } from './presentation'
import './formFields'
import './pageFilters'
import './shortcutChoice'
import './videoPicture'
import './tint'
import './zap'
import { isAppScheme } from '../shared/appLinks'
import { modifiedClick } from '../shared/linkPreview'
import './translation'
import { permitsQuote, quoteSelection } from '../shared/quotes'
import { watchHistorySwipe } from '../shared/historySwipe'
import { ipcRenderer } from 'electron'
import { invokeSession, readSession, stopPresentation } from './mediaSession'
import { hasTransport, type PlaybackAction } from '../shared/nowPlaying'
import type { Events, MediaStatus } from '../shared/bridge'

installPresentation()

let config = {
  optionLittle: true,
  pinned: false,
  shiftPeek: true,
  visible: true,
  little: false,
  peekPage: false,
  hoverCards: false,
  captureGesture: true,
}

const post = (type: string, value?: unknown) => sendGuestMessage(type, value)

// A first paint can precede DOMContentLoaded by several seconds. Let the
// first frame through even while images, scripts or slow subframes load.
if (/^(?:https?|arc-file):$/.test(location.protocol)) {
  // When Chromium embeds a transparent surface, its own black or white
  // default text must have the corresponding canvas behind it. A document
  // must opt into dark text controls using CSS or a color-scheme meta tag.
  const preference = matchMedia('(prefers-color-scheme: dark)')
  function darkCanvas() {
    if (!document.documentElement) return false
    const scheme = getComputedStyle(document.documentElement).colorScheme
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme" i]')?.content
    const tokens = (scheme === 'normal' ? (meta ?? '') : scheme).toLowerCase().split(/\s+/)
    return tokens.includes('dark') && (!tokens.includes('light') || preference.matches)
  }
  const paint = new PerformanceObserver(() => {
    paint.disconnect()
    post('first-paint', darkCanvas())
  })
  paint.observe({ type: 'paint', buffered: true })
  const updateCanvas = () => post('canvas-ink', darkCanvas())
  preference.addEventListener('change', updateCanvas)
  window.addEventListener('load', updateCanvas, { once: true })
}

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
  () => config.visible && !document.fullscreenElement,
  (distance, released) => post('history-swipe', { distance, released }),
  (notify) => {
    const phase = (_: Electron.IpcRendererEvent, name: Events['scrollPhase']) => notify(name)
    const hide = (_: Electron.IpcRendererEvent, next: typeof config) => {
      if (!next.visible) notify('cancel')
    }
    ipcRenderer.on('history-phase', phase)
    ipcRenderer.on('configure', hide)
    return () => {
      ipcRenderer.off('history-phase', phase)
      ipcRenderer.off('configure', hide)
    }
  },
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

// A detached out-of-process frame can leave a stale Chromium target. Its
// parent sometimes has no :hover chain at all. Watch only existing frame
// containers for as long as a preview is visible, without reading a frame.
let releaseFrame: (() => void) | undefined
ipcRenderer.on('watch-link-frame', (_, generation: number) => {
  releaseFrame?.()
  if (!generation || !config.visible || !window.length) return
  const chain = document.querySelectorAll(':hover')
  const last = chain[chain.length - 1]
  // Across a native child surface Chromium can leave :hover on the
  // parent body instead of the frame. Only a real link in the top
  // document rules out a child target.
  if (last?.closest('a[href],area[href]')) return
  const frames = last?.matches('iframe,frame')
    ? [last]
    : Array.from(document.querySelectorAll('iframe,frame'))
  if (!frames.length) return
  const gone = () => {
    releaseFrame?.()
    post('link-frame-gone', generation)
  }
  const observer = new MutationObserver(() => {
    if (frames.some((item) => !item.isConnected)) gone()
  })
  const watched = new Set<Node>()
  for (const item of frames) {
    for (let el = item.parentNode; el && !watched.has(el); el = el.parentNode) {
      watched.add(el)
      observer.observe(el, { childList: true })
    }
    item.addEventListener('load', gone)
  }
  releaseFrame = () => {
    observer.disconnect()
    for (const item of frames) item.removeEventListener('load', gone)
    releaseFrame = undefined
  }
})

function linkIn(event: MouseEvent) {
  return event
    .composedPath()
    .find(
      (el): el is HTMLAnchorElement =>
        el instanceof HTMLAnchorElement && !!el.href && !el.hasAttribute('download'),
    )
}

function handleLink(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented || event.button > 1) return
  const link = linkIn(event)
  if (!link || !['https:', 'http:'].includes(link.protocol)) {
    // Let page handlers cancel the default navigation. A direct app link
    // must still match the final address if a site has a saved grant.
    if (window === top && config.visible && /^https?:$/.test(location.protocol))
      ipcRenderer.send('arc:app-click', link && isAppScheme(link.protocol) ? link.href : '')
    return
  }
  const where =
    modifiedClick(
      {
        primary: event.metaKey || event.ctrlKey,
        shift: event.shiftKey,
        option: event.altKey,
      },
      config,
      event.button === 1,
    ) ??
    (config.pinned && link.target.toLowerCase() === '_blank'
      ? 'peek'
      : config.pinned && link.hostname !== location.hostname
        ? 'check'
        : location.protocol === 'arc-file:'
          ? 'foreground'
          : null)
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
  const session = navigator.mediaSession?.playbackState ?? 'none'
  const candidates = list.filter((item) => hasTransport(item.duration, session) && !item.ended)
  return candidates.find((item) => !item.paused) ?? candidates.find((item) => item.currentTime > 0)
}

let timer: ReturnType<typeof setTimeout> | undefined
let scheduled = false
let prior = ''
let sharing = false
function mediaStatus() {
  scheduled = false
  clearTimeout(timer)
  const el = currentMedia()
  const { next, previous, play, pause, call, display } = readSession()
  if (display !== undefined && display !== sharing) {
    sharing = display
    ipcRenderer.send('arc:display', display)
  }
  const session = navigator.mediaSession
  const meta = session?.metadata
  const explicit =
    (play || pause || next || previous) && session?.playbackState && session.playbackState !== 'none'
  const state: MediaStatus | null =
    el || call || explicit
      ? {
          playing: call ? true : el ? !el.paused : session.playbackState === 'playing',
          video:
            el instanceof HTMLVideoElement &&
            el.videoWidth > 0 &&
            !el.disablePictureInPicture &&
            document.pictureInPictureEnabled,
          position: el?.currentTime ?? 0,
          duration: el && Number.isFinite(el.duration) ? el.duration : 0,
          title: (meta?.title || document.title).slice(0, 180),
          artist: (meta?.artist || '').slice(0, 180),
          pip: !!document.pictureInPictureElement,
          next,
          previous,
          call,
          volume: el?.volume ?? 1,
          muted: el?.muted ?? false,
        }
      : null
  // Do not rerender the sidebar at the media clock's rate. Only the
  // buttons, text, volume or session activity change the card.
  const signature = JSON.stringify(state && { ...state, position: 0 })
  if (signature !== prior) {
    prior = signature
    post('media', state)
  }
  if (state || el || explicit || sharing) timer = setTimeout(mediaStatus, call || sharing ? 450 : 1000)
}
function scheduleMedia() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(mediaStatus)
}
for (const event of [
  'arc-session-change',
  'play',
  'pause',
  'ended',
  'emptied',
  'seeked',
  'loadedmetadata',
  'durationchange',
  'volumechange',
  'enterpictureinpicture',
  'leavepictureinpicture',
]) {
  document.addEventListener(event, scheduleMedia, true)
}

ipcRenderer.on('configure', (_, next: typeof config) => {
  if (!next.visible) releaseFrame?.()
  watchHoverLinks(next.hoverCards && next.visible)
  config = next
})

// Only the focused, top-level document can ask for a chooser. The
// activation check runs in this isolated world, outside the page's code.
document.addEventListener('arc-choose-display', (event) => {
  const policy = Reflect.get(document, 'featurePolicy') as
    { allowsFeature: (name: string) => boolean } | undefined
  const flags = event instanceof CustomEvent ? event.detail : undefined
  if (
    !navigator.userActivation.isActive ||
    !window.isSecureContext ||
    window !== window.top ||
    policy?.allowsFeature('display-capture') === false ||
    typeof flags !== 'string' ||
    !/^[01]{5}$/.test(flags)
  ) {
    document.dispatchEvent(new Event('arc-display-denied'))
    return
  }
  ipcRenderer.send('arc:request-display', flags)
})
ipcRenderer.on('arc:display-denied', () => document.dispatchEvent(new Event('arc-display-denied')))
ipcRenderer.on('arc:receive-display', ({ ports }, origin: string) => {
  if (origin !== location.origin || !ports.length) {
    for (const port of ports) port.close()
    ipcRenderer.send('arc:display', false)
    return
  }
  window.postMessage('arc:display-source', origin, ports)
})
ipcRenderer.on('arc:stop-display', () => {
  stopPresentation()
  scheduleMedia()
})
ipcRenderer.on('playback', (_, action: PlaybackAction, value?: number) => {
  const item = currentMedia()
  if (action === 'volume') {
    if (item && typeof value === 'number' && Number.isFinite(value)) {
      item.volume = Math.max(0, Math.min(value, 1))
      if (item.volume > 0) item.muted = false
    }
  } else if (!invokeSession(action) && item) {
    if (action === 'play')
      void item.play().catch(() => post('notice', 'Open the tab to resume playback.'))
    if (action === 'pause') item.pause()
  }
  scheduleMedia()
})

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
      config.captureGesture && e.isTrusted && e.button === 0 && (e.metaKey || e.ctrlKey) && e.shiftKey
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
    if (!config.captureGesture || !captureStart || !e.isTrusted) return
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
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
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
