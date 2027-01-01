import type { ID } from './types'

// Use the offset at each visit. The current offset can put an earlier
// visit on the wrong side of midnight across a clock change.
export function localHistoryDay(time: number) {
  return Math.floor((time - new Date(time).getTimezoneOffset() * 60_000) / 86_400_000)
}

export interface HistoryPreview {
  visits: number
  links?: number
  pages: number
  first: number
  last: number
}

export interface HistoryProgress {
  ticket: ID
  processed: number
  linksChecked?: number
  added: number
}

export interface HistoryImported extends HistoryProgress {
  stopped: boolean
  error?: string
  suggestedSites?: string[]
}

export type HistorySelection = HistoryPreview | { error: string } | null

// Chromium PageTransition core values. Subframes and qualifiers do not
// become independent visits, and unknown kinds keep the ordinary default.
const transitions = [
  'link',
  'typed',
  'auto_bookmark',
  undefined,
  undefined,
  'generated',
  'auto_toplevel',
  'form_submit',
  'reload',
  'keyword',
  'keyword_generated',
] as const
export type VisitKind = NonNullable<(typeof transitions)[number]>

export function visitKind(index: unknown): VisitKind | undefined {
  return typeof index === 'number' && Number.isInteger(index) ? transitions[index] : undefined
}

export function visitCode(kind?: VisitKind) {
  return Math.max(0, transitions.indexOf(kind ?? 'link'))
}

export interface VisitAttribution {
  /** Present only when autocomplete credit differs from the transition. */
  typedCredit?: boolean
  /** A redirected destination or return visit cannot start a Top Sites segment. */
  indirect?: boolean
}

export interface SiteScore {
  points: number
  today: number
  asOf: number
}

export interface ImportedVisit extends VisitAttribution {
  /** The source browser received this visit from another device. */
  remote?: true
  siteScore?: SiteScore
  url: string
  title: string
  time: number
  transition?: VisitKind
  failed?: boolean
  favicon?: string
}

export interface VisitReferral {
  url: string
  time: number
  fromURL: string
  fromTime: number
}
