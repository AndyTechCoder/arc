import { ipcRenderer } from 'electron'

type Resume = {
  url: string
  point: { left: number; top: number }
  traversal: boolean
}

// Save document coordinates only. Never serialize inputs or history.state.
function reportPosition() {
  ipcRenderer.send('arc:position', { left: scrollX, top: scrollY }, location.href)
}
document.addEventListener('scrollend', reportPosition)
window.addEventListener('pagehide', reportPosition)

// Reading can continue at a new address without another scroll event.
// Wait for synchronous routing (including a scroll to the top) to settle.
// Back and Forward have their own Chromium scroll restoration.
let scheduled = false
window.navigation?.addEventListener('currententrychange', (event) => {
  if (
    scheduled ||
    !event.isTrusted ||
    // A site may save its own state on every scroll tick. Replacing
    // state at the same address needs no extra position report.
    (event.navigationType !== 'push' &&
      (event.navigationType !== 'replace' || event.from.url === location.href))
  )
    return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    reportPosition()
  })
})

// A slow image can delay did-finish-load well past the first usable
// frame. Treat an earlier gesture as a veto too. Don't read its contents.
// The first interaction removes all of these passive listeners.
const events = new AbortController()
function stop() {
  events.abort()
}
const passive = { passive: true, capture: true, signal: events.signal }
for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'pagehide']) {
  window.addEventListener(event, stop, passive)
}

ipcRenderer.once('resume-scroll', (_, { url, point, traversal }: Resume) => {
  if (location.href !== url) return stop()
  // A link can replace the last Forward entry at the same index with
  // another visit to the same URL. A fresh navigation starts at the top.
  const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (
    events.signal.aborted ||
    (traversal && entry?.type !== 'back_forward') ||
    history.scrollRestoration === 'manual' ||
    scrollY ||
    scrollX
  ) {
    stop()
    reportPosition()
    return
  }

  // Feeds often start with a short skeleton. Wait for a real scroll
  // range. Avoid intermediate jumps, and never fight site or user input.
  const observer = new ResizeObserver(restore)
  // Content can overflow two fixed-size boxes without resizing either.
  // Check that range only while a saved position is still out of reach.
  const check = setInterval(restore, 150)
  const timeout = setTimeout(stop, 4000)
  events.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timeout)
      clearInterval(check)
      observer.disconnect()
    },
    { once: true },
  )
  function restore() {
    if (
      events.signal.aborted ||
      location.href !== url ||
      history.scrollRestoration === 'manual' ||
      scrollY ||
      scrollX
    )
      return stop()
    const root = document.scrollingElement
    if (
      !root ||
      root.scrollHeight - root.clientHeight + 1 < Math.abs(point.top) ||
      root.scrollWidth - root.clientWidth + 1 < Math.abs(point.left)
    )
      return
    stop()
    window.scrollTo({ ...point, behavior: 'instant' })
  }
  for (const event of ['scroll', 'popstate', 'hashchange']) window.addEventListener(event, stop, passive)
  if (document.documentElement) observer.observe(document.documentElement)
  if (document.body) observer.observe(document.body)
  restore()
})
