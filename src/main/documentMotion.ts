import {
  screen,
  systemPreferences,
  type BrowserWindow,
  type Rectangle,
  type WebContents,
} from 'electron'
import {
  documentFrame,
  documentLanding,
  headerHeight,
  pixelPoint,
  magnifyDocument,
  sameFrame,
  type DocumentPinch,
  pictureFlight,
  type DocumentPicture,
} from '../shared/documentPicture'
import { appKit } from './appKit'
import { pictureOrigin, pictureTarget } from '../shared/arcPicture'
import { fromGuest, type WindowContext } from './windows'

const key = 'LastDocumentPIPPosition'
type Position = { display: number; x: number; y: number }
const lastSize = new WeakMap<WebContents, { origin: string; bounds: Rectangle }>()

export function placeDocument(
  ctx: WindowContext,
  guest: WebContents,
  request: DocumentPicture & { origin: string },
) {
  const previous = lastSize.get(guest)
  const cached = !request.initial && previous?.origin === request.origin ? previous.bounds : undefined
  const saved =
    !request.initial && !cached && ctx.options.mode === 'browser'
      ? ctx.library.get<Position | undefined>(key, undefined)
      : undefined
  const display =
    saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
      ? screen.getAllDisplays().find((d) => d.id === saved.display)
      : undefined
  const base = display ?? screen.getDisplayMatching(cached ?? ctx.window.getBounds())
  const imported =
    !request.initial && !cached && !saved && ctx.options.mode === 'browser'
      ? ctx.store.data.settings.documentPosition
      : undefined
  const placement = pictureTarget(
    imported,
    screen.getPrimaryDisplay().bounds.height,
    screen.getAllDisplays(),
    base,
  )
  const work = placement.display.workArea
  const frame = documentFrame(work, request, cached)
  // A site keeps its own requested content size. Only a relative position,
  // without a host or tab ID, can follow a manually moved panel across tabs.
  if ((display && saved) || imported) {
    const desired =
      display && saved
        ? { ...frame, x: work.x + saved.x, y: work.y + saved.y }
        : pictureOrigin(frame, work, placement)
    const next = documentLanding(desired, work)
    frame.x = next.x
    frame.y = next.y
  }
  return frame
}

type Motion = (code: number, x: number, y: number, amount: number) => void
let current: { id: number; apply: Motion } | undefined
export function moveDocumentPanel(id: number, code: number, x: number, y: number, amount: number) {
  if (current?.id === id) current.apply(code, x, y, amount)
}

export function followDocument(win: BrowserWindow, guest: WebContents, origin: string) {
  let active = true
  let moving = false
  let drag: { x: number; y: number } | undefined
  let position: { x: number; y: number } | undefined
  let pinch: DocumentPinch | undefined
  let release: NodeJS.Timeout | undefined
  let flight: NodeJS.Timeout | undefined
  let goal: Rectangle | undefined
  const id = win.id
  const usable = () => active && !win.isDestroyed()
  const save = (frame: Rectangle) => {
    const ctx = fromGuest(guest)
    if (!ctx || ctx.options.mode !== 'browser') return
    const display = screen.getDisplayMatching(frame)
    try {
      ctx.library.put(key, {
        display: display.id,
        x: frame.x - display.workArea.x,
        y: frame.y - display.workArea.y,
      } satisfies Position)
    } catch {
      // During app shutdown the library may already be closed.
    }
  }
  const stop = () => {
    clearInterval(flight)
    clearTimeout(release)
    goal = undefined
  }
  const interrupt = () => {
    pinch = undefined
    position = undefined
    stop()
  }
  const land = () => {
    interrupt()
    if (!usable()) return
    moving = false
    const box = win.getBounds()
    const target = documentLanding(box, screen.getDisplayMatching(box).workArea)
    save(target)
    if (target.x === box.x && target.y === box.y) return
    const ctx = fromGuest(guest)
    if (
      !ctx?.store.data.settings.animations ||
      systemPreferences.getAnimationSettings().prefersReducedMotion
    ) {
      win.setPosition(target.x, target.y, false)
      return
    }
    const advance = pictureFlight(box, target, performance.now())
    goal = target
    flight = setInterval(() => {
      if (!usable()) return stop()
      const frame = advance(performance.now())
      win.setPosition(frame.x, frame.y, false)
      if (frame.x === target.x && frame.y === target.y) stop()
    }, 10)
    flight.unref()
  }
  // On macOS Electron's moved event is also sent during a drag. Start
  // only from will-move and wait for the actual mouse-up. A size change
  // or a window manager repositioning the panel must not start a slide.
  const finishDrag = () => {
    if (!moving || !usable()) return
    if (appKit?.holdingDocument(id)) {
      release = setTimeout(finishDrag, 16)
      return
    }
    land()
  }
  win.on('will-move', () => {
    interrupt()
    moving = true
  })
  win.on('moved', () => {
    if (!moving) return
    clearTimeout(release)
    release = setTimeout(finishDrag, 16)
  })
  win.on('will-resize', () => {
    interrupt()
    moving = false
  })
  const apply: Motion = (code, x, y, amount) => {
    if (!usable() || ![x, y, amount].every(Number.isFinite)) return
    stop()
    const box = win.getBounds()
    if (code === 14 || code === 20 || code === 21) {
      position = undefined
      if (code === 20) pinch = undefined
      if (amount) {
        pinch = magnifyDocument(box, screen.getDisplayMatching(box).workArea, x, y, amount, pinch)
        if (!sameFrame(box, pinch.frame)) win.setBounds(pinch.frame, false)
      }
      // AppKit may stop routing the gesture if it leaves the panel.
      if (code === 21) land()
      else release = setTimeout(land, 110)
    } else if (code === 13) {
      pinch = undefined
      const point = position ?? box
      position = { x: point.x + x, y: point.y + y }
      win.setPosition(pixelPoint(position.x), pixelPoint(position.y), false)
      release = setTimeout(land, 110)
    } else if (code === 15) land()
  }
  current = { id, apply }
  appKit?.watchDocument(win.getNativeWindowHandle(), id, headerHeight)
  // A frameless X11 window doesn't get AppKit's manual-move events.
  if (process.platform === 'linux') {
    const header = win.webContents
    header.ipc.on('arc:document-drag', (event, phase) => {
      if (!usable() || event.senderFrame !== header.mainFrame) return
      const point = screen.getCursorScreenPoint()
      if (phase === 'begin') {
        stop()
        const box = win.getBounds()
        drag = { x: point.x - box.x, y: point.y - box.y }
      } else if (phase === 'move' && drag) {
        win.setPosition(point.x - drag.x, point.y - drag.y, false)
      } else if (phase === 'end' && drag) {
        drag = undefined
        land()
      }
    })
  }
  const adjust = () => {
    if (!usable()) return
    interrupt()
    const box = win.getBounds()
    const work = screen.getDisplayMatching(box).workArea
    const request = { width: box.width, height: box.height - headerHeight, back: true, initial: false }
    const { minWidth, minHeight, maxWidth, maxHeight, width, height } = documentFrame(work, request, box)
    win.setMinimumSize(minWidth, minHeight)
    win.setMaximumSize(maxWidth, maxHeight)
    win.setBounds(documentLanding({ ...box, width, height }, work))
  }
  screen.on('display-removed', adjust)
  screen.on('display-metrics-changed', adjust)
  return () => {
    if (usable() && !guest.isDestroyed())
      lastSize.set(guest, { origin, bounds: goal ?? win.getBounds() })
    active = false
    if (current?.id === id) current = undefined
    stop()
    screen.off('display-removed', adjust)
    screen.off('display-metrics-changed', adjust)
  }
}
