import type { Desktop } from './browser'

export const family = process.platform === 'darwin' ? 'Georgia' : 'DejaVu Sans Mono'

// Use a fresh browsing context with no page styles. This checks Blink defaults,
// not a font injected into the top document or a simulated settings preview.
export function sizes(d: Desktop) {
  return d.guest(`(() => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    const doc = frame.contentDocument
    const read = (tag, css) => {
      const probe = doc.body.appendChild(doc.createElement(tag))
      probe.textContent = 'Wellington 671 iii www'
      probe.style.cssText = 'display:inline-block;white-space:nowrap;'+css
      return [doc.defaultView.getComputedStyle(probe).fontSize,probe.getBoundingClientRect().width]
    }
    const [regular,width] = read('span','')
    const result = {
      regular, fixed:read('pre','')[0], tiny:read('span','font-size:4px')[0],
      matches:width===read('span','font-family:"${family}"')[1],
    }
    frame.remove()
    return result
  })()`)
}
