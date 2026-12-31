import type { ID } from './types'
import type { SwitchChoice } from './arcSwitch'

export interface EaselMatch {
  owner: ID
  archive: boolean
  byTitle: boolean
}

export interface SwitchBoard {
  title: string
  recovered: boolean
  imageOnly?: boolean
  pictures: number[]
  matches: EaselMatch[]
  missing: number
  duplicate: boolean
}

export interface BoardPreview {
  token: ID
  documents: SwitchBoard[]
  skipped: number
  flattened: number
}

// The reader owns the documents and generates all local identities.
// Only the reviewed destinations and re-rendered pixels travel back.
export interface BoardChoice {
  token: ID
  targets: ID[]
  pictures: (Uint8Array | null)[]
}

export interface BoardReceipt {
  imported: number
  attached: number
  recovered: number
  imageBoards?: number
  missing: number
}

export function boardSuggestion(
  doc: SwitchBoard,
  choice: Pick<SwitchChoice, 'profiles' | 'categories'>,
) {
  const active = doc.matches.filter(
    (m) => choice.profiles.includes(m.owner) && (!m.archive || choice.categories.includes('archive')),
  )
  // A known identifier always outranks a title. In particular leaving a
  // Profile or the Archive out must not redirect a match to another owner.
  const matches = doc.matches.some((m) => !m.byTitle) ? active.filter((m) => !m.byTitle) : active
  const match = !doc.duplicate && matches.length === 1 ? matches[0] : undefined
  return {
    match,
    ambiguous: doc.duplicate || matches.length > 1,
    target:
      match?.owner ??
      (!doc.duplicate && !doc.matches.length && choice.profiles.length === 1 ? choice.profiles[0] : ''),
  }
}

export function boardTargets(
  preview: BoardPreview,
  choice: Pick<SwitchChoice, 'profiles' | 'categories'>,
  selected: (ID | undefined)[],
) {
  return preview.documents.map((doc, i) => {
    const id = selected[i] ?? boardSuggestion(doc, choice).target
    return choice.profiles.includes(id) ? id : ''
  })
}

export function boardPictures(documents: SwitchBoard[], targets: ID[]) {
  return new Set(documents.flatMap((d, i) => (targets[i] ? d.pictures : [])))
}
