import { DOMMonitor, type FeaturesUpdate } from '@ghostery/adblocker-content'
import { ipcRenderer, webFrame } from 'electron'

// Match only the selectors present in this document. A page with a couple
// of ad slots should not pay for 30,000 CSS selectors on each style change.
if (/^https?:$/.test(location.protocol) && window.top === window) {
  let generation = 0
  let monitor: DOMMonitor | undefined
  const sheets = new Map<string, string>()

  async function request(id: number, features?: FeaturesUpdate) {
    const css: string | null = await ipcRenderer.invoke('arc:page-filters', features).catch(() => null)
    if (id !== generation || css === null) return false
    if (css && !sheets.has(css)) sheets.set(css, webFrame.insertCSS(css, { cssOrigin: 'user' }))
    return true
  }
  function clear() {
    generation++
    monitor?.stop()
    monitor = undefined
    for (const key of sheets.values()) webFrame.removeInsertedCSS(key)
    sheets.clear()
  }
  async function refresh() {
    clear()
    const id = generation
    if (!(await request(id))) return
    const start = () => {
      if (id !== generation || !document.documentElement) return
      monitor = new DOMMonitor((change) => {
        if (change.type !== 'features' || id !== generation) return
        // Bound individual IPC messages on large/infinite feeds. No content
        // text or form fields leave the page and there is no remote lookup.
        const trim = (values: string[]) => values.filter((x) => x.length > 0 && x.length <= 1024)
        const classes = trim(change.classes),
          ids = trim(change.ids),
          hrefs = trim(change.hrefs)
        for (let i = 0; i < Math.max(classes.length, ids.length, hrefs.length); i += 512) {
          void request(id, {
            type: 'features',
            classes: classes.slice(i, i + 512),
            ids: ids.slice(i, i + 512),
            hrefs: hrefs.slice(i, i + 512),
          })
        }
      })
      monitor.start(window)
      monitor.queryAll(window)
    }
    if (document.documentElement) start()
    else document.addEventListener('DOMContentLoaded', start, { once: true })
  }
  ipcRenderer.on('refresh-filters', refresh)
  window.addEventListener('pageshow', (e) => {
    if (e.isTrusted && e.persisted) void refresh()
  })
  window.addEventListener('pagehide', (e) => {
    if (e.isTrusted) clear()
  })
  void refresh()
}
