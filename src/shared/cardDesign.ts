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

export const maxCardBytes = 16 * 1024 * 1024
export function cardImageSize(header: Uint8Array) {
  if (
    header.length < 24 ||
    String.fromCharCode(...header.subarray(0, 16)) !== '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'
  )
    return
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const width = view.getUint32(16),
    height = view.getUint32(20)
  if (width < 120 || width > 2160 || height > 3240 || width / height < 0.5 || width / height > 0.85)
    return
  return { width, height }
}

export function cardPrint(value: unknown): value is string {
  const marker = 'data:image/png;base64,'
  if (
    typeof value !== 'string' ||
    value.length > marker.length + Math.ceil(maxCardBytes / 3) * 4 ||
    !value.startsWith(marker)
  )
    return false
  const data = value.slice(marker.length)
  return (
    data.length >= 88 &&
    data.length % 4 === 0 &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(data) &&
    !!cardImageSize(Uint8Array.from(atob(data.slice(0, 32)), (ch) => ch.charCodeAt(0)))
  )
}
