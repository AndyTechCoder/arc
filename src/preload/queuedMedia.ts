// A window-open child can start a declarative autoplay even when
// Chromium reports it hidden. Pause only the automatic request, before
// playback, without changing the markup or wrapping the site's methods.
export function waitForFirstVisit() {
  if (!document.hidden || window !== window.top) return
  const waiting = new WeakMap<HTMLMediaElement, string>()
  function hold(event: Event) {
    const item = event.target
    if (!event.isTrusted || !document.hidden || !(item instanceof HTMLMediaElement)) return
    if (!item.paused || !item.autoplay || item.srcObject) return
    waiting.set(item, item.currentSrc)
    item.pause()
  }
  function show() {
    if (document.hidden) return
    document.removeEventListener('visibilitychange', show)
    document.removeEventListener('loadstart', hold, true)
    // Sites can withdraw autoplay, replace a source or remove a
    // player while the user is still browsing the opening tab.
    for (const item of document.querySelectorAll<HTMLMediaElement>('video, audio')) {
      if (
        item.paused &&
        !item.ended &&
        item.autoplay &&
        !item.srcObject &&
        waiting.get(item) === item.currentSrc
      ) {
        void item.play().catch(() => {
          // Respect the media policy. The site's own controls remain usable.
        })
      }
    }
  }
  document.addEventListener('loadstart', hold, true)
  document.addEventListener('visibilitychange', show)
}
