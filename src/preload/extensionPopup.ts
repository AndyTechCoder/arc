import { ipcRenderer } from 'electron'

// Some Chromium extension documents do not publish a preferred size.
// Observe the extension's own layout, including the body margin. This
// isolated preload has no request or reply surface for extension scripts.
if (location.protocol === 'chrome-extension:' && window === top) {
  window.addEventListener(
    'DOMContentLoaded',
    () => {
      let previous = ''
      const measure = () => {
        const body = document.body
        if (!body) return
        const rect = body.getBoundingClientRect()
        const style = getComputedStyle(body)
        const margin = (v: string) => parseFloat(v) || 0
        const width = Math.ceil(
          Math.max(rect.width, body.scrollWidth) + margin(style.marginLeft) + margin(style.marginRight),
        )
        const height = Math.ceil(
          Math.max(rect.height, body.scrollHeight) +
            margin(style.marginTop) +
            margin(style.marginBottom),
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
    },
    { once: true },
  )
}
