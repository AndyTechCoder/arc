export type DisplaySample =
  | { kind: 'video'; data: ArrayBuffer; init: VideoFrameBufferInit }
  | { kind: 'audio'; init: AudioDataInit }

export type SurfaceKind = 'tab' | 'window' | 'screen'
export interface ShareSource {
  id: string
  name: string
  host?: string
  media?: 'video' | 'audio'
  image?: string
  current?: boolean
  pageId?: string
}

export interface ScreenQuestion {
  id: string
  origin: string
  guestId: number
  audio: boolean
  screens: boolean
  tabs: ShareSource[]
}

export interface Presentation {
  id: string
  origin: string
  kind: SurfaceKind
  name: string
  casting?: { device: string; connecting: boolean; site?: string }
  requestingPage?: string
  sharedPage?: string
  canSwitch?: boolean
  excludeSelf?: boolean
}

export function safeLabel(name: string) {
  return name
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .slice(0, 240)
}
