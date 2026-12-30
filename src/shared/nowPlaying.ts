export const maxPlayers = 3
export type PlaybackAction =
  'play' | 'pause' | 'nexttrack' | 'previoustrack' | 'volume' | 'togglemicrophone' | 'togglecamera'

// A notification sound can make a tab audible without a controllable
// session. Keep its speaker indicator separate from the media tray.
export function hasTransport(duration: number, session: MediaSessionPlaybackState) {
  return session !== 'none' || !Number.isFinite(duration) || duration > 5
}

type Track = Pick<HTMLMediaElement, 'readyState' | 'paused' | 'ended' | 'currentTime' | 'duration'>

export function isPlayer(item: Track, session: MediaSessionPlaybackState) {
  // A play request can precede both metadata and a rejected promise.
  // Wait for the first metadata event before considering a loading item.
  return (
    item.readyState > 0 &&
    !item.ended &&
    (!item.paused || item.currentTime > 0) &&
    hasTransport(item.duration, session)
  )
}

export function selectPlayer<T extends Track>(
  items: T[],
  session: MediaSessionPlaybackState | ((item: T) => MediaSessionPlaybackState),
) {
  // Only promote a short effect if its session declares playback and
  // there's no real track. It mustn't take over a paused song's controls.
  const tracks = items.filter((item) => isPlayer(item, 'none'))
  const choices =
    tracks.length || session === 'none'
      ? tracks
      : items.filter((item) => isPlayer(item, typeof session === 'function' ? session(item) : session))
  return choices.find((item) => !item.paused) ?? choices[0]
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
