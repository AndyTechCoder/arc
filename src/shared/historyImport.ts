import type { ID } from './types'

export interface HistoryPreview {
  visits: number
  pages: number
  first: number
  last: number
}

export interface HistoryProgress {
  ticket: ID
  processed: number
  added: number
}

export interface HistoryImported extends HistoryProgress {
  stopped: boolean
  error?: string
}

export type HistorySelection = HistoryPreview | { error: string } | null

export interface ImportedVisit {
  url: string
  title: string
  time: number
  favicon?: string
}
