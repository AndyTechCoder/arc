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
  time: number // Capture instant, epoch milliseconds (including sub-millisecond fractions).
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
  | { op: 'start'; id: string; device: string; screen?: string }
