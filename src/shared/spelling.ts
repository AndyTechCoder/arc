export interface WordPreview {
  ticket: string
  profileId: string
  profile: string
  words: string[]
  already: number
  skipped: number
  repeated: number
  backup: boolean
}

export type SpellingAction =
  | { op: 'list'; profileId: string }
  | { op: 'add' | 'remove'; profileId: string; word: string }
  | { op: 'choose'; profileId: string; reportId?: string }
  | { op: 'cancel'; profileId: string; ticket: string }
  | { op: 'save'; profileId: string; ticket: string; indices: number[] }

export type SpellingResult =
  | { stage: 'list'; words: string[] }
  | { stage: 'preview'; preview: WordPreview }
  | { stage: 'done'; added: number; already: number; failed: number }
  | { stage: 'cancelled' }
  | { stage: 'error'; message: string }
