import { screen } from 'electron'
import { send, type WindowContext } from './windows'

export function pointer({ window }: WindowContext) {
  const point = screen.getCursorScreenPoint(),
    origin = window.getContentBounds()
  return { x: point.x - origin.x, y: point.y - origin.y }
}

const watches = new WeakMap<WindowContext, () => void>()

// A DOM mouseleave provides no further samples on the far side of the
// window. Only the focused window with a hidden sidebar needs these, and
// the renderer only needs changes close to the edge or a single exit.
export function trackEdge(ctx: WindowContext, enabled: boolean) {
  watches.get(ctx)?.()
  const win = ctx.window
  if (!enabled || win.isDestroyed() || !win.isFocused()) return
  let last = pointer(ctx)
  const near = (x: number) => x < ctx.state.layout.sidebarWidth + 90
  const tick = setInterval(() => {
    if (win.isDestroyed() || !win.isFocused()) return stop()
    const point = pointer(ctx)
    if (point.x === last.x && point.y === last.y) return
    if (near(point.x) || near(last.x)) send(ctx, 'edgePoint', point)
    last = point
  }, 24)
  function stop() {
    clearInterval(tick)
    watches.delete(ctx)
    win.removeListener('closed', stop)
    win.removeListener('blur', stop)
  }
  win.once('closed', stop)
  win.once('blur', stop)
  watches.set(ctx, stop)
  return last
}
