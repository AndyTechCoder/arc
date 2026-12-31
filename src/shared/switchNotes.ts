import type { NotePreview, SwitchChoice } from './arcSwitch'

// Only these options can change the set of imported Note links or
// existing local copies. Renaming a Profile does not move its documents.
export function noteScope(choice: SwitchChoice) {
  const archive = choice.categories.includes('archive')
  return JSON.stringify([
    choice.ticket,
    choice.profiles,
    choice.spaceTargets,
    choice.categories.includes('notes'),
    archive,
    archive ? choice.archiveTargets : null,
  ])
}

export type ReviewedNotes = NotePreview & { targets: string[]; assigned?: boolean[] }

// An explicit assignment can equal today's suggestion. Keep that choice
// when the switch rechecks the available Profiles or sidebar links.
export function assignNotes(plan: ReviewedNotes, indices: number[], target: string): ReviewedNotes {
  const targets = [...plan.targets]
  const assigned = [...(plan.assigned ?? [])]
  for (const index of indices) {
    targets[index] = target
    assigned[index] = true
  }
  return { ...plan, targets, assigned }
}

export function revisedTargets(next: NotePreview, previous: ReviewedNotes, profiles: string[]) {
  const valid = new Set([...profiles, ...next.links.map((link) => link.id)])
  return next.items.map(({ target }, index) => {
    const prior = previous.targets[index]
    // Automatic suggestions follow the new sidebar. A deliberate choice
    // stays where the user put it, or is left out if no longer available.
    if (!previous.assigned?.[index] && prior === previous.items[index].target) return target
    return valid.has(prior) ? prior : ''
  })
}
