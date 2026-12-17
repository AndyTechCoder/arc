export const maxPlayers = 3
export type PlaybackAction =
  'play' | 'pause' | 'nexttrack' | 'previoustrack' | 'volume' | 'togglemicrophone' | 'togglecamera'

// A notification sound can make a tab audible without a controllable
// session. Keep its speaker indicator separate from the media tray.
export function hasTransport(duration: number, session: MediaSessionPlaybackState) {
  return session !== 'none' || !Number.isFinite(duration) || duration > 5
}

export function playerStack(open: boolean, volumes: boolean[]) {
  const count = Math.min(maxPlayers, volumes.length)
  let offset = 0
  const frames = volumes.slice(0, count).map((volume, index) => {
    const height = open ? 65.5 + (volume ? 33 : 0) : 33
    const bottom = open ? offset : 7 * index
    offset += height + 5
    return {
      height,
      bottom,
      insetInline: open ? 0 : 5 * index,
      opacity: open ? 1 : 1 - index * 0.2,
      zIndex: count - index,
    }
  })
  const last = frames.at(-1)
  return { height: last ? last.height + last.bottom : 0, frames }
}
