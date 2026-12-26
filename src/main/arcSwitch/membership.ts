import { dict, unwrap } from '../../shared/arcFormat'
import { cardPalette, cardShape, type SwitchedCard } from '../../shared/cardDesign'
import { MB, type SourceFolder } from './files'

// This appearance is a local, opt-in setting. Do not recover account
// identity, join date or contact information from a sign-in store.
export function readMembershipCard(files: SourceFolder): SwitchedCard | undefined {
  const file = files.json(['StorableMembershipCard.json'], MB)
  if (!Object.keys(file).length) return
  const value = dict(unwrap(file.value))
  const state = dict(unwrap(file.membershipCardState))
  const candidates = new Map<string, SwitchedCard>()
  for (const entry of [
    file,
    value,
    state,
    dict(unwrap(value.membershipCardState)),
    dict(unwrap(state.value)),
  ]) {
    const shape = cardShape(unwrap(entry.shapeName))
    const palette = unwrap(entry.paletteNumber)
    if (!shape || !cardPalette(palette)) continue
    const name = unwrap(entry.title)
    const title =
      typeof name === 'string' && name.length <= 60 && !/[\p{Cc}\p{Bidi_Control}]/u.test(name)
        ? name.trim()
        : ''
    const card = { design: { shape, palette }, ...(title && { title }) }
    candidates.set(JSON.stringify(card), card)
  }
  if (candidates.size === 1) return candidates.values().next().value
  files.problem(
    candidates.size
      ? 'The saved membership card has conflicting designs. Your card will stay unchanged.'
      : 'This membership card format is unavailable. Your card will stay unchanged.',
  )
  return undefined
}
