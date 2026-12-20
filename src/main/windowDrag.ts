import { whenMoved } from './windows'
import { browserFullScreen } from './fullscreen'
import type { WebContents } from 'electron'
import { appKit } from './appKit'
import { isArrow, permitsDrag, moveFrom, type DragMove, type Grip } from '../shared/windowDrag'
import type { WindowContext } from './windows'

const regions = new WeakMap<WebContents, Grip>()
export function setGrip(guest: WebContents, area?: Grip) {
  if (
    area &&
    [area.height, area.width].every(Number.isFinite) &&
    area.height > 0 &&
    area.height <= 60 &&
    area.width > 0
  )
    regions.set(guest, area)
  else regions.delete(guest)
}

export function handleWindowDrag(ctx: WindowContext, guest: WebContents) {
  whenMoved(guest, (next) => {
    ctx = next
    press = undefined
  })
  let cursor = 'pointer'
  let press: { origin: DragMove; first?: DragMove; native?: boolean } | undefined
  guest.on('cursor-changed', (_ev, next) => {
    cursor = next
  })
  guest.on('before-mouse-event', (e, input) => {
    if (e.defaultPrevented || (!press && input.type !== 'mouseDown')) return
    const window = ctx.window
    const region = regions.get(guest)
    if (
      input.type === 'mouseUp' ||
      input.type === 'mouseLeave' ||
      !region ||
      ctx.shieldPages ||
      !ctx.store.data.settings.dragFromTop ||
      window.isDestroyed() ||
      !window.isFocused() ||
      browserFullScreen(ctx) ||
      window.isMaximized() ||
      input.button !== 'left'
    ) {
      press = undefined
      return
    }
    if (input.type === 'mouseDown') {
      press =
        permitsDrag(input, region, cursor) && input.clickCount === 1
          ? { origin: window.getBounds() }
          : undefined
      return
    }
    if (input.type !== 'mouseMove' || !press || press.native) return
    if (!press.first && !isArrow(cursor)) {
      press = undefined
      return
    }
    if (input.globalX == null || input.globalY == null) return
    const point = { x: input.globalX, y: input.globalY }
    if (!press.first) {
      press.first = point
      if (appKit && appKit.begin(window.getNativeWindowHandle())) press.native = true
    } else {
      const { x, y } = moveFrom(press.first, press.origin, point)
      if (Number.isSafeInteger(x) && Number.isSafeInteger(y)) window.setPosition(x, y, false)
    }
    // Allow the down and up events through to the page. A button with the
    // ordinary arrow cursor still responds to a click and small slips.
    e.preventDefault()
  })
}
