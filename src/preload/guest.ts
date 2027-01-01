import { nativeGuest, sendGuestMessage } from './guestMessage'
import { waitForFirstVisit } from './queuedMedia'
import { linkIn, linkBounds } from './pageLink'
import { followLink, watchMenuLinks } from './nativeLink'
// Runs in the guest's isolated world. Do not expose Electron, runtime state,
// filesystem paths, or application callbacks in the page's main world.
import { watchLinkDrops } from './dropLink'
import { watchHoverLinks } from './linkHover'
import './siteTheme'
import './sitePrompt'
import './protocolHandlers'
import './searchDiscovery'
import './webNotifications'
import { handlerScheme } from '../shared/protocolHandlers'
import './readingPosition'
import './navigationCause'
import { installPresentation } from './presentation'
import './formFields'
import './pageFilters'
import './pageSelectors'
import { configureJSON } from './jsonViewer'
import type { JsonDisplay } from '../shared/jsonDocument'
import './shortcutChoice'
import { configureHighlight, watchFocus } from './focusHighlight'
import { watchTabOrder } from './tabOrder'
import { watchVideoPicture } from './videoPicture'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'
import { shadowMedia } from '../shared/shadowMedia'
import { componentPlayers, mediaAttachment } from './mediaAttachment'
import { reportCallPicture } from './documentPicture'
import { darkCanvas, desktopScheme } from './canvasAppearance'
import './tint'
import './zap'
import { isAppScheme } from '../shared/appLinks'
import { documentViewport, viewportFraction, visibleLink } from '../shared/pageViewport'
import { modifiedClick } from '../shared/linkPreview'
import './translation'
import { pageSelection, permitsQuote, quoteSelection } from '../shared/quotes'
import { watchHistorySwipe } from '../shared/historySwipe'
import { ipcRenderer } from 'electron'
import { invokeSession, readSession, startingAudio, stopPresentation } from './mediaSession'
import { selectPlayer, type PlaybackAction } from '../shared/nowPlaying'
import type { Events, MediaStatus } from '../shared/bridge'

installPresentation()
if (nativeGuest && process.argv.includes('--arc-background-tab')) waitForFirstVisit()

let config = {
  optionLittle: true,
  pinned: false,
  peek: true,
  shiftPeek: true,
  visible: true,
  little: false,
  peekPage: false,
  canSplit: false,
  hoverCards: false,
  focusHighlight: false,
  tabsToLinks: true,
  captureGesture: true,
  jsonDisplay: 'off' as JsonDisplay,
}

const post = (type: string, value?: unknown) => sendGuestMessage(type, value)
watchMenuLinks(() => config)

if (window === top && /^https?:$/.test(location.protocol))
  watchLinkDrops(() => config.visible && !config.little && !config.peekPage)

// A first paint can precede DOMContentLoaded by several seconds. Let the
// first frame through even while images, scripts or slow subframes load.
if (/^(?:https?|arc-file):$/.test(location.protocol)) {
  const paint = new PerformanceObserver(() => {
    paint.disconnect()
    post('first-paint', darkCanvas())
  })
  paint.observe({ type: 'paint', buffered: true })
  const updateCanvas = () => post('canvas-ink', darkCanvas())
  desktopScheme.addEventListener('change', updateCanvas)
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
    const phase = (
      _: Electron.IpcRendererEvent,
      name: Events['scrollPhase'] | Events['historyTravel'],
    ) => notify(name)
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

// A key can already be held when the pointer first enters the window.
// Only send changes from the isolated world's trusted pointer events.
// A script dispatching a synthetic move cannot change the click hint.
let pointerKeys = -1
function trackPointerKeys(e: PointerEvent) {
  const keys = Number(e.metaKey) + 2 * Number(e.ctrlKey) + 4 * Number(e.altKey) + 8 * Number(e.shiftKey)
  if (pointerKeys === keys) return
  pointerKeys = keys
  ipcRenderer.send('arc:pointer-keys', e.metaKey, e.ctrlKey, e.altKey, e.shiftKey)
}
window.addEventListener(
  'pointerover',
  (e) => {
    if (e.isTrusted && !e.relatedTarget) pointerKeys = -1
  },
  true,
)
window.addEventListener('blur', () => {
  pointerKeys = -1
})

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
    trackPointerKeys(e)
    if (!floatingSidebar && !document.fullscreenElement && !atLeft) return
    const view = documentViewport()
    const near = !!document.fullscreenElement && (e.clientX - view.x) * view.scale < 10
    if (!floatingSidebar && !near && !atLeft) return
    atLeft = near
    post('edge-move', { x: (e.clientX - view.x) / view.width, y: (e.clientY - view.y) / view.height })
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
    const active = permitsQuote(location.href) && !!quoteSelection(pageSelection())
    if (hadHighlight === active) return
    hadHighlight = active
    post('highlight', active)
  })
}
document.addEventListener('selectionchange', changedSelection)
document.addEventListener('focusin', changedSelection)
window.addEventListener('pageshow', changedSelection)

// Removing a frame or an open shadow host can leave Chromium reporting
// the old target. Watch the containing elements until the preview goes
// away. Never read a child frame's document.
let releaseFrame: (() => void) | undefined
function linkContainer(point?: { x: number; y: number }) {
  if (window.length || !point) {
    const chain = document.querySelectorAll(':hover')
    let last: Element | null = chain[chain.length - 1] ?? null
    for (let depth = 0; last?.shadowRoot && depth < 32; depth++) {
      const inner: NodeListOf<Element> = last.shadowRoot.querySelectorAll(':hover')
      if (!inner.length) break
      last = inner[inner.length - 1]
    }
    if (!point || last?.closest('a[href],area[href],iframe,frame')) return last
  }
  // An open shadow root can contain a frame absent from window.length.
  if (!point) return null
  const view = documentViewport()
  const x = view.x + point.x / view.scale
  const y = view.y + point.y / view.scale
  let hit = document.elementFromPoint(x, y)
  for (let depth = 0; hit?.shadowRoot && depth < 32; depth++) {
    const inner = hit.shadowRoot.elementFromPoint(x, y)
    if (!inner || inner === hit) break
    hit = inner
  }
  return hit
}
function watchLinkContainer(generation: number, last: Element | null) {
  // Across a native child surface Chromium can leave :hover on the
  // parent body instead of the frame. Only a real link in the top
  // document rules out a child target.
  const link = last?.closest('a[href],area[href]')
  const address = link?.getAttribute('href')
  const targets = link
    ? [link]
    : last?.matches('iframe,frame')
      ? [last]
      : window.length
        ? Array.from(document.querySelectorAll('iframe,frame'))
        : []
  if (!targets.length) return
  const gone = () => {
    releaseFrame?.()
    post('link-frame-gone', generation)
  }
  const observer = new MutationObserver(() => {
    if (link && link.getAttribute('href') !== address) return gone()
    if (targets.every((item) => item.isConnected)) return
    // Chromium can coalesce identical URLs. When a component replaces
    // a link or the pointer crossed to another copy, follow that copy
    // without publishing an address from the page.
    if (link) {
      const current = linkContainer()?.closest('a[href],area[href]')
      if (current && current.getAttribute('href') === address) {
        releaseFrame?.()
        watchLinkContainer(generation, current)
        return
      }
    }
    gone()
  })
  // Moving to the next link can leave the first one in the document.
  // Retarget the watch even if Chromium keeps the same destination.
  const entered = (event: PointerEvent) => {
    if (!event.isTrusted) return
    const next = linkIn(event, true)?.node
    if (!next || next === link) return
    releaseFrame?.()
    watchLinkContainer(generation, next)
  }
  if (link) {
    observer.observe(link, { attributes: true, attributeFilter: ['href'] })
    window.addEventListener('pointerover', entered, true)
  }
  const watched = new Set<Node>()
  for (const item of targets) {
    for (
      let el: Node | null = item.parentNode;
      el && !watched.has(el);
      el = el instanceof ShadowRoot ? el.host : el.parentNode
    ) {
      watched.add(el)
      observer.observe(el, { childList: true })
    }
    if (!link) item.addEventListener('load', gone)
  }
  releaseFrame = () => {
    observer.disconnect()
    if (link) window.removeEventListener('pointerover', entered, true)
    else for (const item of targets) item.removeEventListener('load', gone)
    releaseFrame = undefined
  }
}
ipcRenderer.on('watch-link-frame', (_, generation: number, point?: { x: number; y: number }) => {
  releaseFrame?.()
  if (generation && config.visible) watchLinkContainer(generation, linkContainer(point))
})

// Observe the navigation the website actually chooses. A link handler
// may cancel the default click or replace its target, and a button can
// navigate without any anchor. Only follow this trusted click's task.
function watchPinnedClick(event: MouseEvent, target: Element, link: ReturnType<typeof linkIn>) {
  const rect = visibleLink(linkBounds(target, event.clientX, event.clientY).box, documentViewport())
  const controller = new AbortController()
  const stop = () => controller.abort()
  const timer = setTimeout(stop, 0)
  window.navigation.addEventListener(
    'navigate',
    (e) => {
      if (!e.isTrusted) return
      clearTimeout(timer)
      stop()
      if (
        !config.visible ||
        !config.pinned ||
        !e.cancelable ||
        e.defaultPrevented ||
        e.downloadRequest !== null ||
        e.formData ||
        e.hashChange ||
        (e.navigationType !== 'push' && e.navigationType !== 'replace')
      )
        return
      const to = new URL(e.destination.url)
      if (
        !['https:', 'http:'].includes(to.protocol) ||
        to.hostname === location.hostname ||
        to.username ||
        to.password
      )
        return
      e.preventDefault()
      if (!e.defaultPrevented) return
      // Turning off automatic Peek still leaves the pin on its own
      // site. Let the final click destination open as a regular tab.
      const where = config.peek ? 'peek' : 'foreground'
      if (!followLink(to.href, where, rect, link)) post('link', { url: to.href, where, rect })
    },
    { capture: true, signal: controller.signal },
  )
}

function handleLink(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented || event.button > 1) return
  const link = linkIn(event)
  if (
    config.pinned &&
    config.visible &&
    window === top &&
    window.navigation &&
    !event.button &&
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey
  ) {
    const target = event.composedPath().find((node): node is Element => node instanceof Element)
    if (
      target &&
      !target.closest('form, [download]') &&
      (!link || ['', '_self', '_top', '_parent'].includes(link.target.toLowerCase()))
    ) {
      watchPinnedClick(event, link?.node ?? target, link)
      if (link && ['https:', 'http:'].includes(link.protocol)) return
    }
  }
  if (!link || !['https:', 'http:'].includes(link.protocol)) {
    // Let page handlers cancel the default navigation. A direct app link
    // must still match the final address if a site has a saved grant.
    if (window === top && config.visible && /^https?:$/.test(location.protocol))
      ipcRenderer.send(
        'arc:app-click',
        link && (isAppScheme(link.protocol) || handlerScheme(link.protocol.slice(0, -1)))
          ? link.href
          : '',
      )
    return
  }
  const automaticPeek = config.pinned && config.peek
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
    (automaticPeek && link.target.toLowerCase() === '_blank'
      ? 'peek'
      : automaticPeek && link.hostname !== location.hostname
        ? 'check'
        : location.protocol === 'arc-file:'
          ? 'foreground'
          : null)
  if (!where) return
  const rect = visibleLink(linkBounds(link.node, event.clientX, event.clientY).box, documentViewport())
  // With the platform's native new-tab and new-window modifiers, let
  // Chromium dispatch the page click once and perform its default action.
  // An onclick handler may cancel it, retarget it or change the policy.
  if (
    nativeGuest &&
    config.visible &&
    !config.little &&
    window === top &&
    /^https?:$/.test(location.protocol) &&
    !event.altKey &&
    (event.button === 1 ||
      event.shiftKey ||
      (process.platform === 'darwin' ? event.metaKey : event.ctrlKey)) &&
    (where === 'background' || where === 'foreground' || where === 'peek')
  ) {
    ipcRenderer.send('arc:child-link', link.href, rect, where)
    return
  }
  // Let Chromium follow the real target, including referrerpolicy,
  // rel=noopener and any page-side cancellation or redirect.
  if (
    nativeGuest &&
    where === 'peek' &&
    automaticPeek &&
    config.visible &&
    !config.little &&
    window === top &&
    link.target.toLowerCase() === '_blank' &&
    !event.button &&
    !event.shiftKey &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey
  ) {
    if (rect) ipcRenderer.send('arc:child-link', link.href, rect)
    return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  if (
    config.visible &&
    (!config.little || where === 'window' || where === 'little' || where === 'current') &&
    (where !== 'split' || config.canSplit) &&
    followLink(link.href, where, rect, link)
  )
    return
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

function currentMedia(owners = sameOriginDocuments()) {
  const list = owners.flatMap((owner) => [...owner.querySelectorAll<HTMLMediaElement>('video, audio')])
  list.push(...components.inDocuments(owners))
  const session = navigator.mediaSession?.playbackState ?? 'none'
  return selectPlayer(list, (item) => {
    const local = item.ownerDocument.defaultView?.navigator.mediaSession?.playbackState
    return local && local !== 'none' ? local : session
  })
}

const followMedia = mediaAttachment(scheduleMedia)
let timer: ReturnType<typeof setTimeout> | undefined
let scheduled = false
let prior = ''
let sharing = false
function mediaStatus() {
  scheduled = false
  clearTimeout(timer)
  const owners = sameOriginDocuments()
  const el = currentMedia(owners)
  followMedia(el)
  const video = el?.localName === 'video' ? (el as HTMLVideoElement) : null
  const { next, previous, play, pause, call, display, callPicture } = readSession(el)
  reportCallPicture(!!call, !!callPicture)
  if (display !== undefined && display !== sharing) {
    sharing = display
    ipcRenderer.send('arc:display', display)
  }
  const session = navigator.mediaSession
  const meta = el?.ownerDocument.defaultView?.navigator.mediaSession?.metadata ?? session?.metadata
  const explicit =
    (play || pause || next || previous) && session?.playbackState && session.playbackState !== 'none'
  const state: MediaStatus | null =
    el || call || explicit
      ? {
          playing: call ? true : el ? !el.paused : session.playbackState === 'playing',
          video: !!video && video.videoWidth > 0 && video.ownerDocument.pictureInPictureEnabled,
          position: el?.currentTime ?? 0,
          duration: el && Number.isFinite(el.duration) ? el.duration : 0,
          title: (meta?.title || document.title).slice(0, 180),
          artist: (meta?.artist || '').slice(0, 180),
          pip: owners.some((owner) => !!owner.pictureInPictureElement),
          next,
          previous,
          call,
          volume: el?.volume,
          canToggle: !!el || (session?.playbackState === 'playing' ? pause : play),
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
  // Playback, session changes and removals are event-driven. Live
  // capture can still change track.enabled without an event.
  if (call || sharing) timer = setTimeout(mediaStatus, 450)
}
function scheduleMedia() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(mediaStatus)
}
const mediaEvents = [
  'arc-session-change',
  'play',
  'playing',
  'pause',
  'ended',
  'resize',
  'emptied',
  'seeked',
  'loadedmetadata',
  'durationchange',
  'volumechange',
  'enterpictureinpicture',
  'leavepictureinpicture',
]
const components = componentPlayers(mediaEvents, scheduleMedia)
ipcRenderer.on('arc:playback-started', () => {
  const owners = sameOriginDocuments()
  if (currentMedia(owners)?.paused === false) return
  const players = shadowMedia(owners)
  for (const item of players) {
    if (item.paused || item.ended) continue
    if (item.localName === 'video') watchVideoPicture(item.ownerDocument, item as HTMLVideoElement)
    components.track(item, owners)
  }
  if (players.length) scheduleMedia()
})
document.addEventListener('arc-audio-start', () => {
  const item = startingAudio()
  if (item) components.track(item, sameOriginDocuments())
})

// Only report that a trusted edit occurred. Field contents, names and
// even the frame URL stay in the document. An input may be retargeted to
// a custom element, and controls in a child frame have distinct prototypes.
// Each trusted edit invalidates an outstanding close check, even when two
// edits occur in the same frame. Only the signal goes to the main process.
function noteEdit(e: Event) {
  if (!e.isTrusted) return
  const target = e.composedPath()[0] as HTMLElement | undefined
  const Input = target?.ownerDocument?.defaultView?.InputEvent
  if (
    !target ||
    (!target.isContentEditable &&
      target.localName !== 'textarea' &&
      target.localName !== 'input' &&
      target.localName !== 'select' &&
      !(Input && e instanceof Input && e.inputType))
  )
    return
  ipcRenderer.send('arc:edited')
}

// Media and input events do not bubble out of a frame. Listen once on
// each accessible document, including nested frames that navigate later.
const listening = new WeakSet<Document>()
function watchDocuments(root: Document) {
  for (const owner of sameOriginDocuments(root)) {
    if (listening.has(owner)) continue
    listening.add(owner)
    watchVideoPicture(owner)
    watchFocus(owner)
    watchTabOrder(owner, () => config.tabsToLinks !== false)
    owner.addEventListener('input', noteEdit, true)
    for (const event of mediaEvents) owner.addEventListener(event, scheduleMedia, true)
    owner.addEventListener(
      'load',
      (event) => {
        const frame = event.target as HTMLIFrameElement | null
        if (!event.isTrusted || (frame?.localName !== 'iframe' && frame?.localName !== 'frame')) return
        if (frame.contentDocument) watchDocuments(frame.contentDocument)
        scheduleMedia()
      },
      true,
    )
  }
}
watchDocuments(document)

ipcRenderer.on('configure', (_, next: typeof config) => {
  if (!next.visible) releaseFrame?.()
  watchHoverLinks(next.hoverCards && next.visible)
  configureHighlight(!!next.focusHighlight && next.visible)
  config = next
  configureJSON(next.jsonDisplay ?? 'off')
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
  } else if (!invokeSession(action, item) && item) {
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
import { boxFor, scoreBox, type Box, type Point } from '../shared/capture'
ipcRenderer.on('capture-hit', (_, point: Point) => {
  const view = documentViewport()
  const x = view.x + point.x * view.width,
    y = view.y + point.y * view.height
  let high = 0
  let selected: Box | undefined
  for (const element of document.elementsFromPoint(x, y)) {
    if (element === document.body || element === document.documentElement) continue
    const box = element.getBoundingClientRect()
    const score = scoreBox(
      { x: box.x, y: box.y, width: box.width * view.scale, height: box.height * view.scale },
      innerWidth,
      innerHeight,
      element.tagName,
      getComputedStyle(element).display,
    )
    if (score >= high) {
      selected = viewportFraction(box, view)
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
    const view = documentViewport()
    if (box.width * view.scale < 6 || box.height * view.scale < 6) return
    e.preventDefault()
    e.stopImmediatePropagation()
    window.getSelection()?.removeAllRanges()
    post('capture-gesture', viewportFraction(box, view))
  },
  true,
)
