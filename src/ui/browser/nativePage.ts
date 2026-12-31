import { pageLayer, type PageCommand } from './pageLayer'
import type { PageKey, PageLocation, PageState } from '../../shared/nativePage'
import { get, request, subscribe } from '../store'

const commands = new WeakMap<Electron.WebviewTag, (cmd: PageCommand) => Promise<unknown>>()
export function resetPinch(view: Electron.WebviewTag) {
  return commands.get(view)?.({ op: 'resetPinch' })
}
export function nativeBoost(
  view: Electron.WebviewTag,
  op: 'boostStyle' | 'boostScript',
  value: string,
  origin: string,
) {
  return commands.get(view)?.({ op, value, origin })
}
// Keep the material cut out even while the website is in front. Moving
// the controls above it then needs no intervening opaque compositor frame.
const holes = new Map<HTMLElement, string>()
function backdrop(view: HTMLElement, bounds?: PageLocation) {
  const app = document.querySelector<HTMLElement>('.app')
  if (!app) return
  view.toggleAttribute('data-under', !!bounds?.underneath)
  if (!bounds?.visible || bounds.blank || (bounds.covered && !bounds.topOverlay)) {
    if (!holes.delete(view)) return
    delete view.dataset.surface
  } else {
    const { x, y, width, height, radius: r, flatTop } = bounds
    const a = flatTop ? 0 : r
    const right = x + width,
      bottom = y + height
    holes.set(
      view,
      `M${x + a} ${y} H${right - a} Q${right} ${y} ${right} ${y + a} V${bottom - r} Q${right} ${bottom} ${right - r} ${bottom} H${x + r} Q${x} ${bottom} ${x} ${bottom - r} V${y + a} Q${x} ${y} ${x + a} ${y} Z`,
    )
    view.dataset.surface = ''
  }
  if (!holes.size) {
    app.style.removeProperty('--window-cutouts')
    app.removeAttribute('data-under')
    return
  }
  const path = `M0 0H${innerWidth} V${innerHeight} H0Z ` + [...holes.values()].join(' ')
  app.style.setProperty('--window-cutouts', 'path(evenodd,"' + path + '")')
  app.setAttribute('data-under', '')
}
export function mountPage(view: Electron.WebviewTag, key: PageKey) {
  const send = (cmd: PageCommand) => request('nativePage', { ...key, ...cmd })
  commands.set(view, send)
  view.dataset.nativePage = ''
  const layer = pageLayer(view, send)
  let state: PageState = {
    title: '',
    url: '',
    loading: true,
    back: false,
    forward: false,
    zoom: 1,
    muted: false,
    ready: false,
  }
  let disposed = false
  let last = ''
  let suspended = false
  const stop = window.arc.on('nativePage', (event) => {
    if (event.id !== key.id || event.token !== key.token || disposed) return
    if (event.name === 'native-focus') {
      // On a fresh window Chromium can select the first toolbar button
      // after the page requested focus. Clear its stale ring only once the
      // sibling native view actually receives keyboard focus.
      const button = document.activeElement
      if (button instanceof HTMLButtonElement && button.closest('.window-header')) button.blur()
      return
    }
    if (event.state) state = event.state
    view.dispatchEvent(Object.assign(new Event(event.name), event.data))
  })
  const methods = {
    getWebContentsId: () => key.id,
    getTitle: () => state.title,
    getURL: () => state.url,
    canGoBack: () => state.back,
    canGoForward: () => state.forward,
    isLoading: () => state.loading,
    getZoomFactor: () => state.zoom,
    isAudioMuted: () => state.muted,
    focus: () => void send({ op: 'focus' }),
    send: (channel: string, ...value: unknown[]) => send({ op: 'send', channel, value }),
    loadURL: (value: string) => send({ op: 'load', value }),
    setZoomFactor: (value: number) => {
      state = { ...state, zoom: value }
      void send({ op: 'zoom', value })
    },
    executeJavaScript: (value: string, gesture?: boolean) => send({ op: 'evaluate', value, gesture }),
    insertCSS: (value: string) => send({ op: 'style', value }),
    removeInsertedCSS: (value: string) => send({ op: 'clearStyle', value }),
    findInPage: (text: string, options?: Electron.FindInPageOptions) =>
      window.arc.findInPage({ ...key, text, options }),
    stopFindInPage: (value: 'clearSelection' | 'keepSelection' | 'activateSelection') =>
      void send({ op: 'stopFind', value }),
    goBack: () => void send({ op: 'back' }),
    goForward: () => void send({ op: 'forward' }),
    reload: () => void send({ op: 'reload' }),
    stop: () => void send({ op: 'stop' }),
    sendInputEvent: (value: Electron.MouseInputEvent | Electron.MouseWheelInputEvent) =>
      send({ op: 'input', value }),
  }
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(view, name, { value })
  const frame = view.closest('.page-frame')!
  function focusField(e: FocusEvent) {
    if (!frame.classList.contains('active') || !frame.classList.contains('visible')) return
    if (
      e.target instanceof Element &&
      e.target.closest('input,textarea,[contenteditable=true],[contenteditable=plaintext-only]')
    )
      void send({ op: 'chrome' })
  }
  document.addEventListener('focusin', focusField)
  const place = () => {
    if (disposed || (suspended && !frame.classList.contains('visible'))) return
    const state = get()
    const rect = view.getBoundingClientRect()
    const container = getComputedStyle(view.parentElement!)
    const border = frame.matches('.split.active,[data-sharing]') ? 2 : 0
    const inset = Math.max(0, border - (parseInt(container.paddingLeft) || 0))
    const radius = Math.max(0, Math.round(parseFloat(container.borderBottomLeftRadius) || 0) - border)
    const flatTop = container.borderTopLeftRadius === '0px'
    const visible =
      frame.classList.contains('visible') &&
      getComputedStyle(view).visibility === 'visible' &&
      rect.width > 1 &&
      rect.height > 1
    suspended = !visible
    const moving =
      visible &&
      // Balancing and drop previews resize the live panes. ResizeObserver follows
      // those bounds, with no scaling or need to cover either document.
      (frame
        .getAnimations()
        .some(
          (a) => a.playState === 'running' && a.id !== 'split-balance' && a.id !== 'split-preview',
        ) ||
        !!frame.parentElement?.hasAttribute('data-peek-swipe'))
    // A Library swipe translates the ancestor without resizing the page.
    // Follow the animation through its last frame and the final CSS snap.
    const sliding =
      visible && frame.parentElement?.getAnimations().some((a) => a.playState === 'running')
    if (moving || sliding) queue()
    const scaled =
      Math.abs(rect.width - view.clientWidth) > 1 || Math.abs(rect.height - view.clientHeight) > 1
    const chrome =
      visible &&
      !!(
        state.find ||
        state.sheet ||
        state.sidebarRing ||
        state.editing ||
        (state.panel &&
          !['folder', 'appPreview', 'pull', 'recentPages', 'switcher'].includes(state.panel.kind))
      )
    const blank = !!frame.querySelector('.page-canvas,.elsewhere.restoring')
    // Leave the native surface and its hit testing in place around a
    // passive overlay. This includes site scrollbars, video controls,
    // text selection and independently composited child frames.
    const modal = !!(
      view.clientWidth < 36 ||
      view.clientHeight < 36 ||
      moving ||
      scaled ||
      frame.hasAttribute('data-peek-motion') ||
      state.panel ||
      state.library ||
      (state.drag && !state.drag.external) ||
      state.sheet ||
      state.permissions.length ||
      (!frame.classList.contains('peek') && state.peek) ||
      frame.querySelector('.hover-card,.history-swipe.shown,.history-swipe.fading,.zap-veil') ||
      document.querySelector(
        '.download-flight,.tip,.site-departure,dialog[open],.peek-picture,.library-sliding,.space-sliding,.resizing,.resizing-sidebar',
      )
    )
    const left = state.edge
      ? Math.max(0, Math.ceil(Math.min(innerWidth / 2, state.layout.sidebarWidth) + 43 - rect.left))
      : 0
    const toast = state.toast ? document.querySelector<HTMLElement>('.toast') : null
    const find = !!(state.find && frame.querySelector('.find'))
    const top = Math.max(
      find ? 67 : 0,
      // Leave neighboring split panes alone if the notice and its
      // shadow end outside their bounds.
      toast && rect.right > toast.offsetLeft - 40 && rect.bottom > toast.offsetTop - 32
        ? Math.ceil(toast.offsetTop + toast.offsetHeight + 40 - rect.top)
        : 0,
    )
    const label =
      state.status?.pageId === frame.getAttribute('data-page') && frame.querySelector('.status-pill')
    // A wide link can rise above the pointer at the foot of the page.
    // Leave room for the shadow when clipping the live native surface.
    let bottom = label ? Math.ceil(rect.bottom - label.getBoundingClientRect().top) + 14 : 0
    // A detached download is a control above the lower left of the page.
    // Reserve its footer strip only in panes it intersects. The rest of
    // each document keeps native hit testing, even during a long transfer.
    const bin = visible && document.querySelector<HTMLElement>('.floating-download, .little-transfer')
    if (bin && !modal) {
      const card = document.querySelector<HTMLElement>('.download-rename')
      for (const item of [bin, card]) {
        if (item && rect.left < item.offsetLeft + item.offsetWidth + 18)
          bottom = Math.max(bottom, Math.ceil(rect.bottom - item.offsetTop) + 18)
      }
    }
    const covered = visible && !blank && !!(modal || top || bottom || left)
    const remaining = covered && !modal ? { top, left, bottom } : undefined
    // Zap uses a multiply blend. A transparent web surface on top of a
    // native sibling would instead paint a solid rectangle over the site.
    // Composite this pane in the shell for the lifetime of the inspector.
    const inspector = !!(state.editingZap && frame.querySelector('.zap-veil'))
    const underneath = !!(
      covered &&
      modal &&
      !inspector &&
      !moving &&
      !scaled &&
      !state.peek &&
      (!state.drag || state.drag.external) &&
      !frame.classList.contains('peek') &&
      view.clientWidth >= 36 &&
      view.clientHeight >= 36
    )
    const value: PageLocation = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(1, view.clientWidth),
      height: Math.max(1, view.clientHeight),
      radius,
      visible,
      blank,
      underneath,
      sidebarOverPeek: !!(state.edge && state.peek),
      // A late first frame must neither hide the entrance animation nor
      // replace the live page behind it with the window material.
      topOverlay: !!(top && remaining && !state.peek),
      covered: covered && !underneath,
      remaining,
      chrome,
      inset,
      flatTop,
    }
    view.dataset.overlayProbe = JSON.stringify({
      clock: Math.round(performance.now()), moving, scaled, visible, blank,
      panel: state.panel?.kind, peek: !!state.peek, modal, underneath, left, top, bottom,
      toast: !!toast, label: !!label, inspector, covered:value.covered,
      bin: !!bin, status: !!state.status, animations:frame.getAnimations().map(anim=>[anim.id,anim.playState]),
      tips:document.querySelectorAll('.tip').length,
    })
    const next = JSON.stringify(value)
    if (next === last || disposed) return
    last = next
    backdrop(view, value)
    void send({ op: 'move', value })
    layer.cover(value, moving || scaled || !!state.peek || inspector)
  }
  let pending = 0
  const queue = () => {
    if (!pending && !disposed && (!suspended || frame.classList.contains('visible')))
      pending = requestAnimationFrame(() => {
        pending = 0
        place()
      })
  }
  const area = frame.parentElement!
  const transitions = ['transitionrun', 'transitionend', 'transitioncancel']
  const slide = (event: Event) => {
    if (event.target === area) queue()
  }
  for (const event of transitions) area.addEventListener(event, slide)
  // ResizeObserver already runs after layout, before the resized controls
  // are painted. Waiting for the next RAF would keep the previous native
  // clip visible through the newly enlarged opening for an extra frame.
  const resize = new ResizeObserver(place)
  resize.observe(view)
  const watcher = new MutationObserver(queue)
  watcher.observe(frame, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['class', 'style', 'data-side', 'data-peek-motion'],
  })
  watcher.observe(document.querySelector('.app')!, {
    attributes: true,
    childList: true,
    attributeFilter: ['class', 'style', 'data-finished-swipe'],
  })
  // Flight nodes outlive the download event and disappear when their
  // animation finishes, independently of any React render.
  const flights = document.querySelector('.flight-layer')
  if (flights) watcher.observe(flights, { childList: true })
  let preview = get().peek?.id
  const unwatch = subscribe(() => {
    const next = get().peek?.id
    if (next && next !== preview && !suspended && frame.classList.contains('visible')) layer.prepare()
    preview = next
    queue()
  })
  place()
  void send({ op: 'mount' })
  return () => {
    commands.delete(view)
    disposed = true
    document.removeEventListener('focusin', focusField)
    backdrop(view)
    layer.release()
    if (pending) cancelAnimationFrame(pending)
    watcher.disconnect()
    unwatch()
    for (const event of transitions) area.removeEventListener(event, slide)
    resize.disconnect()
    stop()
    void send({ op: 'dispose' })
  }
}
