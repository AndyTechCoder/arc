import type { ID, Theme } from './types'

export const switchCategories = [
  ['bookmarks', 'Bookmarks', 'Nested under Bookmarks in the first Space of each Profile.'],
  ['history', 'Browsing history', 'Visits, dates, page titles and local address suggestions.'],
  ['archive', 'Archived tabs', 'Original dates, names and archive reasons go to their matching Spaces.'],
  ['commands', 'Command Bar choices', 'Addresses previously picked in the same Profile.'],
  ['downloads', 'Download history', 'Names and source links. Files stay where you saved them.'],
  ['icons', 'Website icons', 'Saved icons from Arc, with no background requests.'],
  ['profile', 'Profile preferences', 'Search, zoom, site restrictions and archive intervals.'],
  ['layout', 'Window and Sidebar', 'Sidebar width, visibility, expanded folders and the last Space.'],
  [
    'routes',
    'Air Traffic Control',
    'Add matching rules before local rules and use Arc’s default destination.',
  ],
  [
    'preferences',
    'Arc preferences',
    'Apply supported switches for Peek, Little Arc and related behavior.',
  ],
  ['shortcuts', 'Keyboard shortcuts', 'Apply supported custom key combinations and priorities.'],
  ['boosts', 'Boosts', 'Bring over local visual designs. Review before turning one on.'],
  ['notes', 'Local Notes', 'Copy the text of Notes stored in Arc’s document folder.'],
  ['media', 'Captures', 'Available local screenshots go to the Library.'],
  [
    'extensions',
    'Extensions',
    'Save an install list with the original order and pins. Review access before installation.',
  ],
] as const
export type SwitchCategory = (typeof switchCategories)[number][0]
export type SwitchCounts = Partial<Record<SwitchCategory, number>>
export interface SwitchSpace {
  id: ID
  name: string
  icon: string
  theme?: Theme
  pins: number
  folders: number
  splits: number
  today: number
}
export interface SwitchProfile {
  id: ID
  name: string
  directory: string
  favorites: number
  easels?: number
  notes?: number
  spaces: SwitchSpace[]
  counts: SwitchCounts
  history?: { first: number; last: number }
  previous?: string
}
export interface SwitchPreview {
  ticket: ID
  profiles: SwitchProfile[]
  counts: SwitchCounts
  problems: string[]
  setup: boolean
  settings: string[]
  shortcuts: string[]
  archiveGroups: { index: number; label: string; count: number }[]
  otherWindows: number
  defaults: SwitchCategory[]
}
export interface SwitchChoice {
  ticket: ID
  profiles: ID[]
  categories: SwitchCategory[]
  reopen: boolean
  otherWindows?: boolean
  archiveTargets?: (ID | null)[]
}
export interface SwitchProgress {
  ticket: ID
  stage: 'checking' | 'scanning' | 'copying' | 'finishing'
  label: string
  step: number
  total: number
}
export interface SwitchExtension {
  id: string
  name: string
  version: string
  pinned: boolean
  enabled: boolean
  store: boolean
}
export interface SwitchDestination {
  id: ID
  name: string
  directory: string
  spaceId: ID
  spaces: number
  pages: number
  folders: number
  counts: SwitchCounts
  liveFolders?: ID[]
  extensions: SwitchExtension[]
}
export interface SwitchWindow {
  spaceId: ID
  selection: Record<ID, ID | null>
  layout: Partial<import('./bridge').WindowLayout>
}
export interface SwitchReport {
  id: ID
  when: number
  profiles: SwitchDestination[]
  counts: SwitchCounts
  skipped: string[]
  spaceId: ID
  backup: string
  layout?: { sidebarWidth?: number; sidebarHidden?: boolean; toolbar?: boolean }
}
export type SwitchRequest =
  | { op: 'choose' }
  | { op: 'inspect'; ticket: ID }
  | { op: 'apply'; choice: SwitchChoice }
  | { op: 'cancel'; ticket: ID }
  | { op: 'report' }
  | { op: 'note'; profileId: ID; id: ID }
  | { op: 'passwords' | 'addresses'; ticket: ID; profileId: ID }
  | { op: 'extension'; ticket: ID; profileId: ID; id: string }
export type SwitchResult =
  | { stage: 'chosen'; ticket: ID }
  | { stage: 'review'; preview: SwitchPreview }
  | { stage: 'done'; report: SwitchReport; reports?: SwitchReport[] }
  | { stage: 'error'; message: string }
  | { stage: 'note'; body: string }
  | { stage: 'installed'; name: string }
  | { stage: 'cancelled' | 'empty' }

export function countSwitch(sources: SwitchCounts[]) {
  const result: SwitchCounts = {}
  for (const [id] of switchCategories) {
    const sum = sources.reduce((sum, c) => sum + (c[id] ?? 0), 0)
    if (sum) result[id] = sum
  }
  return result
}
