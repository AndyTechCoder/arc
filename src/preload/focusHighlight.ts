import { ipcRenderer } from 'electron'
import { documentViewport, viewportFraction } from '../shared/pageViewport'

const native = process.argv.includes('--arc-native-highlight')
let enabled = false
let pending = 0
let animation: Animation | undefined

function clear() {
  cancelAnimationFrame(pending)
  pending = 0
  animation?.cancel()
  animation = undefined
  if (native) ipcRenderer.send('arc:page-focus')
}

export function configureHighlight(next: boolean) {
  if (enabled === next) return
  enabled = next
  if (!enabled) clear()
}

// The frame may have borders or a CSS scale, and a pinch can move the
// visual viewport without moving the layout viewport. Report only the
// visible part of a focus target in a same-origin embedded document.
function rectangle(target: Element) {
  let { x, y, width, height } = target.getBoundingClientRect()
  let owner = target.ownerDocument
  while (owner !== document) {
    const frame = owner.defaultView?.frameElement
    if (!frame || !frame.isConnected || !('offsetWidth' in frame) || !('offsetHeight' in frame)) return
    const box = frame.getBoundingClientRect()
    const scaleX = box.width / Number(frame.offsetWidth)
    const scaleY = box.height / Number(frame.offsetHeight)
    const left = Math.max(0, x),
      top = Math.max(0, y)
    width = (Math.min(frame.clientWidth, x + width) - left) * scaleX
    height = (Math.min(frame.clientHeight, y + height) - top) * scaleY
    x = box.x + (left + frame.clientLeft) * scaleX
    y = box.y + (top + frame.clientTop) * scaleY
    owner = frame.ownerDocument
  }
  if (width <= 0 || height <= 0) return
  return viewportFraction({ x, y, width, height }, documentViewport())
}

// Without AppKit, add a transient shadow to the active element. No
// wrapper nodes, attribute changes, layout work or focusable overlay.
function fallback(target: Element) {
  const full = [
    '0 0 0 9px #101010',
    '0 0 0 10px white',
    ...Array.from({ length: 9 }, (_, i) => {
      const alpha = Math.round(192 * ((9 - i) / 9) ** 2)
      return '0 0 0 ' + (11 + i) + 'px rgb(16 16 16 / ' + alpha / 255 + ')'
    }),
  ].join(',')
  const prior = animation?.playState === 'running'
  animation?.cancel()
  animation = target.animate(
    [
      { boxShadow: prior ? full : 'none', offset: 0 },
      { boxShadow: full, offset: 1 / 17 },
      { boxShadow: full, offset: 11 / 17 },
      { boxShadow: 'none', offset: 1 },
    ],
    { duration: 1700, composite: 'add' },
  )
  const active = animation
  active.onfinish = () => {
    if (animation === active) animation = undefined
  }
}

export function watchFocus(owner: Document) {
  owner.addEventListener(
    'focusin',
    (e) => {
      if (!enabled || !e.isTrusted) return
      const target = e.composedPath()[0] as Element
      if (target?.nodeType !== Node.ELEMENT_NODE) return
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => {
        pending = 0
        if (!enabled || !target.isConnected || !owner.hasFocus() || !target.matches(':focus')) return
        if (!native) return fallback(target)
        const box = rectangle(target)
        if (box) ipcRenderer.send('arc:page-focus', box)
      })
    },
    true,
  )
}

window.addEventListener('blur', () => {
  if (enabled) clear()
})
window.addEventListener('pagehide', () => {
  if (enabled) clear()
})
