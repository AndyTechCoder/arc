import type { Requests, TabDestination, TabPointer } from '../shared/bridge'
import { send, windows, type WindowContext } from './windows'

type Point = TabPointer['point']

// All coordinates are screen DIPs until the final conversion to the
// receiving window's content area. A toolbar or title bar may have an inset.
export function windowUnderDrag(source: WindowContext, point: Point) {
  return [...windows.values()]
    .filter((other) => {
      if (
        other === source ||
        other.window.isDestroyed() ||
        !other.window.isVisible() ||
        other.window.isMinimized()
      )
        return false
      const box = other.window.getBounds()
      return (
        point.x >= box.x &&
        point.x < box.x + box.width &&
        point.y >= box.y &&
        point.y < box.y + box.height
      )
    })
    .sort(
      (a, b) =>
        +b.window.isAlwaysOnTop() - +a.window.isAlwaysOnTop() || (b.lastFocus ?? 0) - (a.lastFocus ?? 0),
    )[0]
}

function supports(source: WindowContext, target: WindowContext) {
  return (
    target.shared === source.shared &&
    target.ready &&
    ['browser', 'blank'].includes(target.options.mode) &&
    ['browser', 'blank'].includes(source.options.mode) &&
    !target.window.isDestroyed() &&
    !target.window.webContents.isDestroyed()
  )
}
function relativeTo(source: WindowContext, target: WindowContext, value: TabPointer) {
  const box = target.window.getContentBounds()
  const scale = target.window.webContents.getZoomFactor()
  return {
    point: { x: (value.point.x - box.x) / scale, y: (value.point.y - box.y) / scale },
    single: source.store === target.store ? value.single : undefined,
    grab: source.store === target.store ? value.grab : undefined,
    count: value.count,
  }
}

const hints = new WeakMap<WindowContext, WindowContext>()
const tracking = new WeakSet<WindowContext>()
export function previewTransfer(source: WindowContext, value: Requests['tabDrag'][0]) {
  const last = hints.get(source)
  const over = value && windowUnderDrag(source, value.point)
  const target = over && supports(source, over) ? over : undefined
  if (last && last !== target) {
    hints.delete(source)
    send(last, 'draggedTabs', null)
  }
  if (!target || !value) return
  hints.set(source, target)
  if (!tracking.has(source)) {
    tracking.add(source)
    source.window.once('closed', () => previewTransfer(source, null))
  }
  // No URLs, page data, or cross-workspace identifiers travel with a hover.
  send(target, 'draggedTabs', relativeTo(source, target, value))
}

let serial = 0
const waiting = new Map<number, { receiver: WindowContext; finish: (answer?: TabDestination) => void }>()
export function confirmDrop(receiver: WindowContext, answer: Requests['tabDrop'][0]) {
  const pending = waiting.get(answer.reply)
  if (pending?.receiver === receiver) pending.finish(answer.destination)
}

export function readDestination(source: WindowContext, target: WindowContext, value: TabPointer) {
  // Don't retract the hover before measuring the final gap. The extra slot
  // in the Favorites grid may itself have created the row under the pointer.
  if (hints.get(source) === target) hints.delete(source)
  else previewTransfer(source, null)
  if (!supports(source, target)) {
    send(target, 'draggedTabs', null)
    return
  }
  // Ask the owner of the actual scrolled, per-window layout. A timeout or
  // missing answer cancels the drop. Never convert it to a new window.
  return new Promise<TabDestination | undefined>((resolve) => {
    const reply = ++serial
    const timer = setTimeout(() => finish(), 1500)
    function finish(answer?: TabDestination) {
      clearTimeout(timer)
      waiting.delete(reply)
      resolve(answer)
    }
    waiting.set(reply, { receiver: target, finish })
    send(target, 'draggedTabs', { ...relativeTo(source, target, value), reply })
  })
}
