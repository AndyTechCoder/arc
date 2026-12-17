import { ipcRenderer, webFrame } from 'electron'

// Chromium's injected stylesheets do not edit the root's style attribute
// or leave a style element in the website's markup.
if (/^https?:$/.test(location.protocol) && window.top === window) {
  let key = ''
  let applied = ''
  const apply = (css: string) => {
    if (css === applied) return
    if (key) webFrame.removeInsertedCSS(key)
    key = css ? webFrame.insertCSS(css) : ''
    applied = css
  }
  ipcRenderer.on('site-palette', (_, next: string) => apply(next))
  if (process.argv.includes('--arc-site-palette')) {
    const css = ipcRenderer.sendSync('arc:site-palette')
    if (css) apply(css)
  }
}
