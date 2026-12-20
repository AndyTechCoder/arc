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

ipcRenderer.once('resume-scroll', (_, { url, point, traversal }: Resume) => {
  if (location.href !== url) return
  // A link can replace the last Forward entry at the same index with
  // another visit to the same URL. A fresh navigation starts at the top.
  const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (
    (traversal && entry?.type !== 'back_forward') ||
    history.scrollRestoration === 'manual' ||
    scrollY ||
    scrollX
  ) {
    reportPosition()
    return
  }

  // Feeds often start with a short skeleton. Wait for a real scroll
  // range. Avoid intermediate jumps, and never fight site or user input.
  const events = new AbortController()
  const observer = new ResizeObserver(restore)
  const timeout = setTimeout(stop, 4000)
  function stop() {
    clearTimeout(timeout)
    observer.disconnect()
    events.abort()
  }
  function restore() {
    if (location.href !== url || history.scrollRestoration === 'manual' || scrollY || scrollX)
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
  for (const event of [
    'wheel',
    'touchstart',
    'pointerdown',
    'keydown',
    'scroll',
    'pagehide',
    'popstate',
    'hashchange',
  ]) {
    window.addEventListener(event, stop, { passive: true, capture: true, signal: events.signal })
  }
  if (document.documentElement) observer.observe(document.documentElement)
  if (document.body) observer.observe(document.body)
  restore()
})
