export type SyncTotals = { spaces: number; tabs: number; folders: number }
export type SyncReview = { token: string; ids: string[]; peeks: number }
export type SyncStatus = {
  phase: 'off' | 'on' | 'paused' | 'locked' | 'waiting' | 'error'
  folder?: string
  counts?: SyncTotals & { devices: number; time: number }
  review?: SyncReview
  message?: string
  remembered?: boolean
  connected?: boolean
}
export type SyncSetup = {
  id: string
  folder: string
  step: 'new' | 'enter' | 'join'
  remember: boolean
  phrase?: string
  counts?: SyncTotals
}
export type SyncRequest =
  | { op: 'status' | 'choose' | 'stop' | 'run' | 'pause' | 'resume' | 'showCard' }
  | { op: 'apply'; token: string }
  | { op: 'cancel'; id: string }
  | { op: 'verify'; id: string; phrase: string }
  | { op: 'start'; id: string; remember: boolean }
  | { op: 'unlock'; phrase: string; remember: boolean }
  | { op: 'saveCard'; id?: string; image: string }
export type SyncReply = {
  status: SyncStatus
  setup?: SyncSetup
  phrase?: string
  error?: string
  saved?: boolean
  canRemember?: boolean
}
