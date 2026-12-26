import type { ExtensionInfo } from './bridge'

// A keyword becomes a destination only through the explicit Tab hint.
// It is never a URL, a stored Site Search or a fallback web search.
export type Keyword = Pick<ExtensionInfo, 'id' | 'path' | 'version' | 'name' | 'icon'> & {
  keyword: string
}
export type KeywordScope = Keyword & { profileId: string; key: string }
export type KeywordDisposition = 'currentTab' | 'newForegroundTab' | 'newBackgroundTab'
export type KeywordInput = { key: string } & (
  | { op: 'start'; profileId: string; id: string; path: string; version: string; keyword: string }
  | { op: 'change'; revision: number; text: string }
  | { op: 'delete'; revision: number; content: string }
  | { op: 'enter'; revision: number; content?: string; disposition: KeywordDisposition }
  | { op: 'cancel' }
)
export type DescriptionRun = { text: string; match: boolean; dim: boolean; url: boolean }
export type KeywordSuggestion = { content: string; runs: DescriptionRun[]; deletable: boolean }
export type KeywordUpdate = { key: string } & (
  | { op: 'default'; runs: DescriptionRun[] }
  | { op: 'suggest'; revision: number; suggestions: KeywordSuggestion[] }
  | { op: 'end' }
)
const controls = /[\p{Cc}\p{Bidi_Control}]/u
export function extensionKeyword(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 64 ||
    controls.test(value) ||
    /[\s/\\]/u.test(value)
  )
    return
  return value.toLowerCase()
}

export function matchKeyword(items: ExtensionInfo[], input: string) {
  const key = extensionKeyword(input)
  if (!key) return
  const hits = items.filter((item) => !item.disabled && item.keyword === key)
  if (hits.length !== 1) return
  const { name, id, path, version, icon } = hits[0]
  if (!name.trim() || controls.test(name)) return
  return { id, path, version, icon, name: name.trim().slice(0, 80), keyword: key }
}

export function keywordText(text: unknown): text is string {
  return typeof text === 'string' && text.length <= 2048 && !controls.test(text)
}

// Chromium accepts a small XML vocabulary in descriptions. Parse into
// inert text runs. No extension HTML, attributes, URLs or event handlers
// enter the command surface. Count all lengths before expanding %s.
const entities = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }))
export function descriptionRuns(value: unknown): DescriptionRun[] | undefined {
  if (typeof value !== 'string' || !value || value.length > 4096 || controls.test(value)) return
  const stack: string[] = []
  const result: DescriptionRun[] = []
  const token = /<(\/?)(url|dim|match)>|&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});|[^<&]+/y
  let i = 0,
    buffer = ''
  const flush = () => {
    if (!buffer) return
    result.push({
      text: buffer,
      dim: stack.includes('dim'),
      url: stack.includes('url'),
      match: stack.includes('match'),
    })
    buffer = ''
  }
  while (i < value.length) {
    const next = token.exec(value)
    if (!next || result.length >= 128) return
    i = token.lastIndex
    const [part, close, tag, entity] = next
    if (tag) {
      flush()
      if (close) {
        if (stack.pop() !== tag) return
      } else if (stack.push(tag) > 12) return
    } else if (entity?.startsWith('#')) {
      const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
      if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return
      const char = String.fromCodePoint(code)
      if (controls.test(char)) return
      buffer += char
    } else buffer += entity ? entities.get(entity) : part
  }
  flush()
  if (stack.length || !result.some((r) => r.text.trim())) return
  return result
}

export function defaultDescription(runs: DescriptionRun[], text: string) {
  let replaced = false
  return runs.map((run) => {
    if (replaced || !run.text.includes('%s')) return run
    replaced = true
    return { ...run, text: run.text.replace('%s', () => text) }
  })
}

export function keywordSuggestions(value: unknown) {
  if (!Array.isArray(value)) return []
  const found: KeywordSuggestion[] = []
  const seen = new Set<string>()
  for (const entry of value.slice(0, 32)) {
    const content = entry?.content
    if (!keywordText(content) || !content.trim() || seen.has(content)) continue
    const runs = descriptionRuns(entry?.description)
    if (!runs) continue
    found.push({ content, runs, deletable: entry.deletable === true })
    seen.add(content)
    if (found.length >= 10) break
  }
  return found
}
