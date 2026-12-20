export type Point = { x: number; y: number }
const gravity = 2630
const launchHeight = 90
const apex = Math.sqrt((2 * launchHeight) / gravity)
export const binHold = 30_000
export const trayPitch = 56
export const trayWait = 200
export const trayLeave = 70
export const trayMask = 170

// Solve y(t)=y₀−v₀t+gt²/2 at the descending intersection with the
// destination. Parameterizing x by elapsed time keeps its speed constant.
export function downloadPath(origin: Point, destination: Point) {
  const drop = Math.max(0, launchHeight + destination.y - origin.y)
  const end = apex + Math.sqrt((2 * drop) / gravity)
  function frame(ms: number) {
    const t = Math.max(0, Math.min(end, ms / 1000))
    const ascent = Math.min(1, t / apex)
    const descent = Math.max(0, (t - apex) / (end - apex))
    return {
      x: origin.x + ((destination.x - origin.x) * t) / end,
      y: origin.y - launchHeight + (gravity * (t - apex) ** 2) / 2,
      diameter: 32 + 16 * ascent - 48 * descent,
      opacity: ascent,
      angle: -45 * Math.max(0, 1 - (2 * t) / end),
    }
  }
  return { apex: apex * 1000, duration: end * 1000, frame }
}

export function flightGeometry(source: Point, width: number, height: number, hidden = false) {
  const end = { x: hidden ? 18 : 33, y: height - 37 }
  const start = { x: Math.max(0, Math.min(source.x, width)), y: Math.max(0, Math.min(source.y, height)) }
  return { ...downloadPath(start, end), start, end }
}

export function trayClock(started: number, now = Date.now(), locale?: string) {
  const elapsed = Math.max(0, Math.floor((now - started) / 1000))
  if (elapsed < 2) return 'Just now'
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'long' })
  const [secs, unit] =
    elapsed < 60
      ? ([1, 'second'] as const)
      : elapsed < 3600
        ? ([60, 'minute'] as const)
        : elapsed < 86400
          ? ([3600, 'hour'] as const)
          : ([86400, 'day'] as const)
  return format.format(-Math.floor(elapsed / secs), unit)
}

export interface FolderItem {
  id: string
  directory: boolean
  name: string
  modified: number
}
export type FolderRequest = { profileId: string } & (
  | { op: 'status' | 'watch' | 'leave' | 'enable' | 'disable' | 'reset' }
  | { op: 'show' | 'open' | 'hide' | 'drag' | 'icon'; id: string }
)
export interface FolderResult {
  enabled: boolean
  hidden: number
  blocked?: boolean
  files: FolderItem[]
  icon?: string
}
