// Match the named cutouts in the Mac membership card catalog. Keep
// the palette index separate from the local landscape and recovery card.
export const cardShapes = ['Squiggle', 'Leaf', 'Curve', 'Arch'] as const
export type CardShape = (typeof cardShapes)[number]
export type CardDesign = { shape: CardShape; palette: number }
export type SwitchedCard = { design: CardDesign; title?: string }

export function cardShape(name: unknown): CardShape | undefined {
  if (typeof name !== 'string') return
  const n = /^Shape([1-4])$/.exec(name)
  if (n) return cardShapes[Number(n[1]) - 1]
  return cardShapes.find(
    (key) => name === key || name === 'shape-' + key.toLowerCase() || name === key.toLowerCase(),
  )
}
export function cardPalette(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 8
}

export function validCardDate(day: string, today: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    day <= today &&
    day >= '0001-01-01' &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  )
}
