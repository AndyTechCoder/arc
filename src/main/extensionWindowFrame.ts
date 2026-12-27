import type { Rectangle } from 'electron'
import { restoreFrame } from './windowSession'

const bounds = ['left', 'top', 'width', 'height'] as const
const allowed = new Set<string>([...bounds, 'state', 'focused', 'drawAttention'])

// Validate the complete request before changing focus, attention or bounds.
// Only the normal state can have explicit bounds. Dimensions use logical
// pixels, including negative origins on a display to the left of the Mac.
export function windowEdit(
  input: unknown,
  normal: Rectangle,
  workAreas: Rectangle[],
  minimum: { width: number; height: number },
) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.has(key))
  )
    throw Error('Unsupported window options.')
  const request = input as chrome.windows.UpdateInfo
  const { state, focused, drawAttention } = request
  if (state !== undefined && !['normal', 'maximized', 'minimized', 'fullscreen'].includes(state))
    throw Error('Unsupported window state.')
  if ([focused, drawAttention].some((value) => value !== undefined && typeof value !== 'boolean'))
    throw Error('Expected boolean window options.')
  if (
    (focused === true && state === 'minimized') ||
    (focused === false && (state === 'maximized' || state === 'fullscreen'))
  )
    throw Error('Window focus conflicts with the requested state.')
  let frame: Rectangle | undefined
  if (bounds.some((name) => request[name] !== undefined)) {
    if (state !== undefined && state !== 'normal')
      throw Error('Only normal windows can have explicit bounds.')
    for (const name of bounds) {
      const value = request[name]
      if (value !== undefined && (!Number.isInteger(value) || value < -2147483648 || value > 2147483647))
        throw Error('Invalid window bounds.')
    }
    const { left = normal.x, top = normal.y, width = normal.width, height = normal.height } = request
    frame = restoreFrame({ x: left, y: top, width, height }, workAreas, minimum)
    if (!frame) throw Error('Invalid window bounds.')
  }
  return { state, focused, drawAttention, frame }
}
