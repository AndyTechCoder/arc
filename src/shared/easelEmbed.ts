import type { EaselObject } from './types'
import { webURL } from './urls'

export type EmbeddedVideo = Extract<EaselObject['embed'], { type: 'video' }>

function position(time: string | null) {
  if (!time) return 0
  const match = /^(?:(\d{1,3})h)?(?:(\d{1,5})m)?(?:(\d{1,7})s?)?$/.exec(time)
  if (!match) return 0
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0)
}

// Never pass an arbitrary URL or a publisher's embed HTML as a player.
// Rebuild supported players from their media IDs. Preserve the original
// URL separately for export and the card's Open in New Tab action.
export function videoPlayer(address: string): string | undefined {
  const url = webURL(address)
  if (!url || url.port || address.length > 8192) return
  const host = url.hostname.replace(/^www\./, '')
  const parts = url.pathname.split('/').filter(Boolean)
  const t = position(
    url.searchParams.get('start') ||
      url.searchParams.get('t') ||
      url.hash.match(/^#t=(.*)$/)?.[1] ||
      null,
  )
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = parts[0] === 'video' ? parts[1] : parts[0]
    if (!id || !/^\d{1,16}$/.test(id)) return
    const player = new URL('https://player.vimeo.com/video/' + id)
    // An unlisted video can carry a privacy hash in either spelling.
    const hash = url.searchParams.get('h') || (parts[0] === id ? parts[1] : undefined)
    if (hash && /^[a-zA-Z0-9]{6,32}$/.test(hash)) player.searchParams.set('h', hash)
    if (t) player.hash = 't=' + t + 's'
    return player.href
  }
  let id: string | null | undefined
  if (host === 'youtu.be') id = parts[0]
  else if (
    ['youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'music.youtube.com'].includes(host)
  ) {
    if (parts[0] === 'watch') id = url.searchParams.get('v')
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1]
  }
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return
  const player = new URL('https://www.youtube-nocookie.com/embed/' + id)
  if (t) player.searchParams.set('start', String(t))
  return player.href
}

export function previewTarget(item: EaselObject) {
  if (item.kind === 'image' && item.source) return webURL(item.source.url)?.href
  if (item.kind !== 'link' || !item.href || !webURL(item.href)) return
  if (item.embed?.type === 'video') return videoPlayer(item.embed.url)
  return item.href
}

export type PreviewBox = { x: number; y: number; width: number; height: number }
export type PreviewRequest =
  | { op: 'open'; doc: string; item: string; target: string }
  | { op: 'place'; token: string; box?: PreviewBox }
  | { op: 'reload' | 'close'; token: string }
export type PreviewEvent = { token: string; state: 'ready' | 'closed' | 'failed' }
