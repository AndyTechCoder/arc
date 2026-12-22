export type CastSource = 'tab' | 'screen'
export interface CastEncoding {
  width: number
  height: number
  fps: number
  bitrate: number
  audioBitrate: number
}
export const castDefaults: CastEncoding = {
  width: 1280,
  height: 720,
  fps: 30,
  bitrate: 4000000,
  audioBitrate: 96000,
}
export interface CastFrame {
  kind: 'video' | 'audio'
  time: number // Fractional milliseconds on the capture clock, aligned to the sender in startStream.
  key: boolean
  data: Uint8Array
}

export interface CastDevices {
  id: string
  devices: { id: string; name: string }[]
  unavailable?: boolean
}
export type CastAction =
  | { op: 'open'; id: string; guestId: number }
  | { op: 'close' | 'screens'; id: string }
  | { op: 'start'; id: string; device: string; screen?: string; site?: boolean }

export type CastQuestion = { id: string; guestId: number; site: string; supported: boolean }
export type PresentationData = { text: string } | { bytes: string }
export type PresentationEvent =
  | { op: 'denied'; name: 'NotFoundError' | 'NotAllowedError' | 'OperationError' }
  | { op: 'connected'; id: string; url: string }
  | { op: 'data'; value: PresentationData }
  | { op: 'close' | 'terminate' }
