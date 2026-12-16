import { DEFAULT_WIDTH } from './workspace'

export const MIN_WIDTH = 164
export const MAX_WIDTH = 500
export const NARROW_WIDTH = 212

export function sidebarDrag(
  start: number,
  translation: number,
  velocity: number,
  windowWidth: number,
  canSnap = true,
) {
  const raw = Math.round(start + translation)
  const hidden = raw < MIN_WIDTH / 2
  const snap = canSnap && Math.abs(raw - DEFAULT_WIDTH) < 14 && Math.abs(velocity) < 50
  // If the edge is dragged all the way shut the previous docked width is
  // restored by the next toggle. The raw pointer may cross back during a drag.
  return {
    hidden,
    width: hidden
      ? start
      : Math.min(
          Math.floor(windowWidth / 2),
          MAX_WIDTH,
          Math.max(MIN_WIDTH, snap ? DEFAULT_WIDTH : raw),
        ),
  }
}

const music = [
  'bandcamp.com',
  'music.apple.com',
  'music.youtube.com',
  'nts.live',
  'pandora.com',
  'soundcloud.com',
  'spotify.com',
  'tidal.com',
]
export function musicSite(hostname: string) {
  return music.some((domain) => domain === hostname || hostname.endsWith('.' + domain))
}
