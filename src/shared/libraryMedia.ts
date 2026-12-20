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
  sources: MediaSource[]
  files: LocalMedia[]
  blocked: ComputerSource[]
  hidden: number
}
export type MediaRequest =
  | { op: 'read' | 'show' | 'stop' | 'resetHidden' }
  | { op: 'toggle'; source: MediaSource }
  | { op: 'hide' | 'trash' | 'open' | 'showInFolder' | 'drag' | 'copy'; id: string; trayOrder?: number }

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
