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

export function revisedTargets(
  next: NotePreview,
  previous: NotePreview & { targets: string[] },
  profiles: string[],
) {
  const valid = new Set([...profiles, ...next.links.map((link) => link.id)])
  return next.items.map(({ target }, index) => {
    const prior = previous.targets[index]
    // Automatic suggestions follow the new sidebar. A deliberate choice
    // stays where the user put it, or is left out if no longer available.
    if (prior === previous.items[index].target) return target
    return valid.has(prior) ? prior : ''
  })
}
