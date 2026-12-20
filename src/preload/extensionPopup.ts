import { ipcRenderer } from 'electron'

// Some Chromium extension documents do not publish a preferred size.
// Observe the extension's own layout, including the body margin. This
// isolated preload has no request or reply surface for extension scripts.
if (location.protocol === 'chrome-extension:' && window === top) {
  ipcRenderer.once('arc:watch-extension-size', () => {
    let previous = ''
    const measure = () => {
      const body = document.body
      if (!body) return
      const rect = body.getBoundingClientRect()
      const style = getComputedStyle(body)
      const margin = (v: string) => parseFloat(v) || 0
      // In quirks mode the body can be the viewport's scrolling
      // element. Its scroll size then includes the host window even
      // when the extension requests a smaller, fixed size.
      const viewport = document.scrollingElement === body
      const scrollWidth = viewport && body.scrollWidth <= innerWidth ? 0 : body.scrollWidth
      const scrollHeight = viewport && body.scrollHeight <= innerHeight ? 0 : body.scrollHeight
      const width = Math.ceil(
        Math.max(rect.width, scrollWidth) + margin(style.marginLeft) + margin(style.marginRight),
      )
      const height = Math.ceil(
        Math.max(rect.height, scrollHeight) + margin(style.marginTop) + margin(style.marginBottom),
      )
      const key = width + ':' + height
      if (key === previous || width <= 0 || height <= 0) return
      previous = key
      ipcRenderer.send('arc:extension-size', { width, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(document.documentElement)
    if (document.body) observer.observe(document.body)
    window.addEventListener('load', measure, { once: true })
    measure()
  })
}
