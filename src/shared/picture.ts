import type { Point, Rectangle } from 'electron'

import type { SitePreferences } from './types'

export function automaticPicture(site?: SitePreferences, now = Date.now()) {
  if (site?.pictureInPicture === false) return 'blocked'
  const until = site?.picturePausedUntil
  return typeof until === 'number' && Number.isSafeInteger(until) && until > now ? 'paused' : 'allowed'
}

export function changeAutomaticPicture(
  site: SitePreferences,
  choice: 'allowed' | 'blocked' | 'paused',
  now = Date.now(),
) {
  if (choice === 'paused') {
    // The local day can be shorter or longer than 24 hours.
    if (site.pictureInPicture !== false) site.picturePausedUntil = new Date(now).setHours(24, 0, 0, 0)
    return
  }
  delete site.picturePausedUntil
  site.pictureInPicture = choice === 'allowed'
}

export type VideoStatus = {
  token: string
  width: number
  height: number
  presentedWidth: number
  paused: boolean
  time: number
  duration: number
  rate: number
}
export type VideoPanel = Pick<VideoStatus, 'paused' | 'time' | 'duration' | 'rate'> & {
  site: string
  chromiumOrigin?: boolean
}
export type VideoOperation =
  'back' | 'minimize' | 'close' | 'toggle' | 'pause' | 'play' | 'earlier' | 'later'
export type VideoAction = VideoOperation | { seek: number }
export type PictureInput =
  | VideoAction
  | { gesture: 'move' | 'resize'; delta: Point; edge?: string; final?: boolean }
  | { gesture: 'zoom'; anchor: Point; pixels: number }
export interface PictureDisplay {
  bounds: Rectangle
  workArea: Rectangle
}
export const pictureInset = 10
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

// AppKit and the browser use points for placement. Do not convert through
// the pixel scale when changing displays or restoring a saved position.
export function fitVideo(display: PictureDisplay, aspect: number, preferred: number) {
  const room = display.workArea
  const minimum = Math.max(224, 126 * aspect)
  const maximum = Math.min(
    Math.max(224, Math.floor(display.bounds.width * 0.617)),
    room.width - 2 * pictureInset,
    Math.max(126, room.height - 2 * pictureInset) * aspect,
  )
  const width = Math.max(1, Math.round(clamp(preferred, Math.min(minimum, maximum), maximum)))
  return {
    width,
    height: Math.max(1, Math.min(room.height - 2 * pictureInset, Math.round(width / aspect))),
  }
}

export function onScreen(box: Rectangle, display: PictureDisplay) {
  const { workArea: r } = display
  return {
    ...box,
    x: Math.round(clamp(box.x, r.x + pictureInset, r.x + r.width - box.width - pictureInset)),
    y: Math.round(clamp(box.y, r.y + pictureInset, r.y + r.height - box.height - pictureInset)),
  }
}

// The controls may open on a different monitor. Never fly through the
// gap between displays or convert a window position to backing pixels.
export function videoLaunch(display: PictureDisplay, target: Rectangle, origin: Point) {
  const { bounds } = display
  if (
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.y) ||
    origin.x < bounds.x ||
    origin.y < bounds.y ||
    origin.x >= bounds.x + bounds.width ||
    origin.y >= bounds.y + bounds.height
  )
    return
  const source = onScreen(
    { ...target, x: origin.x - target.width / 2, y: origin.y - target.height / 2 },
    display,
  )
  if (Math.hypot(source.x - target.x, source.y - target.y) < 12) return
  return source
}

export function placeVideo(
  display: PictureDisplay,
  aspect: number,
  preferred: number,
  prior?: Rectangle,
) {
  const { width, height } = fitVideo(display, aspect, prior?.width ?? preferred)
  const { workArea: r } = display
  return onScreen(
    {
      width,
      height,
      x: prior?.x ?? r.x + r.width - width - pictureInset,
      y: prior?.y ?? r.y + pictureInset,
    },
    display,
  )
}

// A corner stays ten points in, including when a display moves, its work
// area changes or a new video changes the frame's aspect ratio. A deliberate
// position away from the edges keeps its offset from the old work area.
export function restoreVideo(display: PictureDisplay, aspect: number, box: Rectangle, area: Rectangle) {
  const next = display.workArea
  const { width, height } = fitVideo(display, aspect, box.width)
  const offset = (start: number, end: number, available: number) => {
    if (Math.abs(end - pictureInset) <= 1 && end < start) return available - pictureInset
    return start
  }
  const left = box.x - area.x
  const top = box.y - area.y
  return onScreen(
    {
      x: next.x + offset(left, area.width - left - box.width, next.width - width),
      y: next.y + offset(top, area.height - top - box.height, next.height - height),
      width,
      height,
    },
    display,
  )
}

// Wheel anchors are fractions of the controls' current size. An earlier
// resize may still be making its way through Chromium's compositor.
export function zoomVideo(
  display: PictureDisplay,
  aspect: number,
  box: Rectangle,
  anchor: Point,
  pixels: number,
  remainder = 0,
) {
  return scaleVideo(
    display,
    aspect,
    box,
    anchor,
    (box.width + remainder) * Math.pow(1.2, clamp(-pixels / 100, -4, 4)),
  )
}

// Keep a docked edge fixed even when the video shrinks away from it.
// For a loose window resize around its original center. Measuring from
// the starting frame avoids a one-point drift at every odd pixel width.
export function pinchVideo(
  display: PictureDisplay,
  aspect: number,
  start: Rectangle,
  previousWidth: number,
  amount: number,
) {
  const area = display.workArea
  function axis(leading: number, trailing: number) {
    if (Math.abs(leading - pictureInset) <= 1) return 0
    if (Math.abs(trailing - pictureInset) <= 1) return 1
    return 0.5
  }
  const left = start.x - area.x
  const top = start.y - area.y
  const anchor = {
    x: axis(left, area.width - left - start.width),
    y: axis(top, area.height - top - start.height),
  }
  return scaleVideo(display, aspect, start, anchor, previousWidth * clamp(1 + amount, 0.5, 2))
}

function scaleVideo(
  display: PictureDisplay,
  aspect: number,
  box: Rectangle,
  anchor: Point,
  preferred: number,
) {
  const { width, height } = fitVideo(display, aspect, preferred)
  const frame = onScreen(
    {
      width,
      height,
      x: box.x + (box.width - width) * clamp(anchor.x, 0, 1),
      y: box.y + (box.height - height) * clamp(anchor.y, 0, 1),
    },
    display,
  )
  // Slow trackpads can report fractions of a point. Preserve those, but
  // never accumulate excess scroll at the minimum or maximum size.
  return { frame, remainder: Math.round(preferred) === width ? preferred - width : 0 }
}

export function resizeVideo(
  display: PictureDisplay,
  aspect: number,
  box: Rectangle,
  edge: string,
  delta: Point,
) {
  const left = edge.includes('w')
  const top = edge.includes('n')
  const horizontal = left || edge.includes('e')
  const vertical = top || edge.includes('s')
  // Positive travel grows the window on either axis. When the two
  // directions disagree, cancel equal distances in screen points
  // *before* converting any remaining vertical travel to width. Comparing
  // scaled magnitudes instead produces a jump as the pointer crosses
  // the diagonal, especially on wide or portrait videos.
  const dx = horizontal ? delta.x * (left ? -1 : 1) : 0
  const dy = vertical ? delta.y * (top ? -1 : 1) : 0
  const distance =
    dx * dy < 0
      ? (dx + dy) * (Math.abs(dx) >= Math.abs(dy) ? 1 : aspect)
      : Math.abs(dx) >= Math.abs(dy * aspect)
        ? dx
        : dy * aspect
  const { width, height } = fitVideo(display, aspect, box.width + distance)
  return onScreen(
    {
      width,
      height,
      x: box.x + (box.width - width) * (left ? 1 : horizontal ? 0 : 0.5),
      y: box.y + (box.height - height) * (top ? 1 : vertical ? 0 : 0.5),
    },
    display,
  )
}

// A plain finger lift stays exactly where it was released. AppKit signals
// a flick separately by starting a momentum phase after the lift.
export function throwVideo(display: PictureDisplay, box: Rectangle, velocity: Point) {
  const r = display.workArea
  const right = box.x + box.width / 2 + velocity.x * 0.21 >= r.x + r.width / 2
  const down = box.y + box.height / 2 + velocity.y * 0.21 >= r.y + r.height / 2
  return onScreen({ ...box, x: right ? r.x + r.width : r.x, y: down ? r.y + r.height : r.y }, display)
}
export const scrubFactor = (dy: number) => 2 ** -clamp(Math.round(-dy / 60), 0, 4)
export function scrub(position: number, duration: number, trackWidth: number, dx: number, dy: number) {
  return clamp(position + ((duration * dx) / Math.max(1, trackWidth)) * scrubFactor(dy), 0, duration)
}
export function enforceTime(position: number, duration: number) {
  return clamp(Number.isFinite(position) ? position : 0, 0, Math.max(0, duration))
}
export function validVideoAction(action: unknown): action is VideoAction {
  if (typeof action === 'string')
    return ['back', 'minimize', 'close', 'toggle', 'pause', 'play', 'earlier', 'later'].includes(action)
  return (
    !!action &&
    typeof action === 'object' &&
    'seek' in action &&
    typeof action.seek === 'number' &&
    Number.isFinite(action.seek)
  )
}
