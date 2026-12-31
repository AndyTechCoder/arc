import type { Profile, SearchEngine, SiteSearch } from './types'

// A built-in engine's label and shortcut are editable. Its request URL
// and its identity for suggestions and extension approvals are fixed.
export const ENGINES: Record<SearchEngine, string> = {
  Google: 'https://www.google.com/search?q=%s',
  DuckDuckGo: 'https://duckduckgo.com/?q=%s',
  Bing: 'https://www.bing.com/search?q=%s',
  Ecosia: 'https://www.ecosia.org/search?q=%s',
  Kagi: 'https://kagi.com/search?q=%s',
  Perplexity: 'https://www.perplexity.ai/search?q=%s',
  Brave: 'https://search.brave.com/search?q=%s',
  Yahoo: 'https://search.yahoo.com/search?p=%s',
}

export const builtins = Object.keys(ENGINES) as SearchEngine[]
export type EngineRow = SiteSearch & { engine: SearchEngine }

const original = new Map<SearchEngine, EngineRow>(
  builtins.map((engine) => {
    const template = ENGINES[engine]
    const keyword = engine === 'Yahoo' ? 'yahoo.com' : new URL(template).hostname.replace(/^www\./, '')
    return [
      engine,
      {
        engine,
        id: 'builtin-engine-' + engine,
        name: engine === 'Yahoo' ? 'Yahoo!' : engine,
        keyword,
        template,
      },
    ]
  }),
)

export function engineRow(p: Pick<Profile, 'engineAliases'>, engine: SearchEngine) {
  const item = original.get(engine)
  if (!item) return
  const label = p.engineAliases?.[engine]
  if (label === null) return
  return label ? { ...item, name: label.name, keyword: label.keyword } : item
}

export function engineRows(p: Pick<Profile, 'engineAliases'>) {
  const result: EngineRow[] = []
  for (const key of builtins) {
    const row = engineRow(p, key)
    if (row) result.push(row)
  }
  return result
}

export function sameEngineRow(p: Profile, previous: EngineRow) {
  const current = engineRow(p, previous.engine)
  return current?.name === previous.name && current.keyword === previous.keyword
}

export function removeEngine(p: Profile, row: EngineRow) {
  // A controlling extension can be disabled at any time. Preserve
  // the engine it will return to as well as today's default.
  if ((p.defaultSearchId === undefined && p.engine === row.engine) || !sameEngineRow(p, row))
    return false
  p.engineAliases ??= {}
  p.engineAliases[row.engine] = null
  return true
}

export function validateEngineEdit(p: Profile, original: EngineRow, draft: SiteSearch) {
  if (!sameEngineRow(p, original))
    return 'This search engine changed. Reopen it to see the latest version.'
  const name = draft.name.trim(),
    keyword = draft.keyword.trim().toLowerCase()
  if (!name || !keyword || /\s/.test(keyword)) return 'Use a name and a shortcut without spaces.'
  if (name.length > 80 || keyword.length > 80 || /[\p{Cc}\p{Bidi_Control}]/u.test(name + keyword))
    return 'Use a name and shortcut of up to 80 visible characters each.'
  if (
    engineRows(p).some((row) => row.engine !== original.engine && row.keyword === keyword) ||
    p.searches.some((site) => site.keyword === keyword)
  )
    return 'That shortcut is already in use.'
  return { name, keyword }
}

export function editEngine(p: Profile, original: EngineRow, draft: SiteSearch) {
  const next = validateEngineEdit(p, original, draft)
  if (typeof next === 'string') return false
  p.engineAliases ??= {}
  p.engineAliases[original.engine] = next
  return true
}
