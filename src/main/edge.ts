import { screen } from 'electron'
import { MAX_WIDTH } from '../shared/sidebar'
import { appKit } from './appKit'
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
  const id = win.id
  function move(x: number, y: number) {
    if (watches.get(ctx) !== stop) return
    if (win.isDestroyed() || !win.isFocused()) return stop()
    if (x === last.x && y === last.y) return
    if (near(x) || near(last.x)) send(ctx, 'edgePoint', { x, y })
    last = { x, y }
  }
  function sample() {
    if (win.isDestroyed()) return stop()
    const { x, y } = pointer(ctx)
    move(x, y)
  }
  const native = appKit?.monitorEdge?.(id, win.getNativeWindowHandle(), MAX_WIDTH, move)
  // Window geometry can change under a stationary pointer.
  if (native) {
    win.on('move', sample)
    win.on('resize', sample)
  }
  const tick = native ? undefined : setInterval(sample, 24)
  function stop() {
    if (watches.get(ctx) !== stop) return
    if (native) {
      appKit?.monitorEdge?.(id)
      win.removeListener('move', sample)
      win.removeListener('resize', sample)
    }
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
