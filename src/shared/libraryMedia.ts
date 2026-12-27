import type { MediaItem } from './types'

export const imageFormats = new Map(
  Object.entries({
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
  }),
)
export const mediaSources = {
  documents: 'Documents',
  desktop: 'Desktop',
  screenshots: 'Screenshots',
  captures: 'Arc Captures',
  downloads: 'Downloads',
} as const
export type MediaSource = keyof typeof mediaSources
export const sourceNames = Object.keys(mediaSources) as MediaSource[]
export type ComputerSource = Exclude<MediaSource, 'captures'>
export interface LocalMedia {
  id: string
  source: ComputerSource
  name: string
  created: number
  movie: boolean
}
export interface LibraryMedia {
  enabled: boolean
  introductionHidden?: boolean
  sources: MediaSource[]
  files: LocalMedia[]
  blocked: ComputerSource[]
  hidden: number
}
export type MediaRequest =
  | { op: 'read' | 'show' | 'stop' | 'resetHidden' | 'dismissIntro' | 'learnMore' }
  | { op: 'toggle'; source: MediaSource }
  | {
      op: 'hide' | 'trash' | 'open' | 'viewer' | 'showInFolder' | 'drag' | 'copy'
      id: string
      trayOrder?: number
    }

export const screenshotLifetime = 86_400_000
export function recentScreenshots(files: LocalMedia[], now: number) {
  return files.filter(
    (item) =>
      item.source === 'screenshots' && item.created > now - screenshotLifetime && item.created <= now,
  )
}

export function localMediaURL(file: LocalMedia, thumbnail = false) {
  return 'arc-media://local/' + file.id + (thumbnail ? '/thumbnail' : '')
}

export type RecentImage = LocalMedia | MediaItem

export function recentImages(
  media: LibraryMedia | undefined,
  captures: MediaItem[],
  profileId: string,
  now: number,
): RecentImage[] {
  if (!media) return []
  const images: RecentImage[] =
    media.enabled && media.sources.includes('screenshots') ? recentScreenshots(media.files, now) : []
  // Arc Captures belong to one Profile. They don't need or imply access
  // to the Mac's screenshot folder.
  if (media.sources.includes('captures'))
    for (const capture of captures)
      if (
        capture.profileId === profileId &&
        capture.created <= now &&
        capture.created > now - screenshotLifetime
      )
        images.push(capture)
  return images.sort((a, b) => b.created - a.created).slice(0, 6)
}

export function mediaUrl(item: RecentImage, small = false) {
  return 'source' in item
    ? localMediaURL(item, small)
    : 'arc-media://' + item.id + (small ? '/thumbnail' : '')
}
