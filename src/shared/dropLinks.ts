import { webURL } from './webURL'

const formats = ['text/uri-list', 'text/x-moz-url', 'text/plain'] as const
export type LinkFormat = (typeof formats)[number]
export const maxDroppedTabs = 32
export const linkFormat = (data: Pick<DataTransfer, 'types'>) =>
  formats.find((type) => data.types.includes(type))

const invalid = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
export function dropURL(value: string) {
  if (value.length > 8192 || /[\t\r\n]/.test(value)) return
  return webURL(value)?.href
}

export function dropLines(format: LinkFormat, input: string) {
  if (!input || input.length > 131072 || invalid.test(input)) return []
  const lines = input.split(/\r\n?|\n/).map((s) => s.trim())
  // Mozilla uses pairs of URL and caption. Never use a supplied caption
  // as a title or a second link.
  if (format === 'text/x-moz-url') return lines.filter((s, i) => s && i % 2 === 0)
  if (format === 'text/uri-list') return lines.filter((s) => s && !s.startsWith('#'))
  return lines.filter(Boolean)
}

// The page accepts one explicit web address. Leave file drops to the
// destination, and never search a drag's plain-text fallback.
export function droppedLink(data: Pick<DataTransfer, 'types' | 'getData'>) {
  const format = linkFormat(data)
  if (!format || data.types.includes('Files')) return
  const lines = dropLines(format, data.getData(format))
  return lines.length === 1 ? dropURL(lines[0]) : undefined
}
