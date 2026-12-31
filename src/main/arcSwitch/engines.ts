import type { SwitchSearchShortcut } from '../../shared/arcSwitch'
import type { Dict } from '../../shared/arcFormat'
import { fixedKeyword, siteSearches } from '../../shared/search'
import { builtins, ENGINES, engineRows } from '../../shared/engines'
import { webURL } from '../../shared/webURL'
import type { SearchEngine, SiteSearch } from '../../shared/types'
import { fixedAddress } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { searchTemplate } from '../openSearch'
import { label } from './files'

// An edited built-in keeps its prepopulate ID and usually has
// safe_for_autoreplace=0. Only recognize an installed engine by its
// actual HTTPS results page. Never trust an ID to supply the recipient.
// A different page at a familiar host goes through custom search review.
export function installedEngine(raw: unknown, prepopulate?: unknown): SearchEngine | undefined {
  if (typeof raw !== 'string' || raw.length > 4096 || /[\p{Cc}\p{Bidi_Control}\\]/u.test(raw)) return
  const stock = typeof prepopulate === 'number' && prepopulate > 0
  if (stock && raw.startsWith('{google:baseURL}search?') && /[?&]q=\{searchTerms\}(?:&|$)/.test(raw))
    return 'Google'
  const value = raw.replace('{searchTerms}', '%s')
  const url = webURL(stock ? value.replace('{google:pathWildcard}', '') : value)
  if (!url || url.protocol !== 'https:' || url.port || url.hash) return
  const host = url.hostname.replace(/^www\./, '')
  for (const key of builtins) {
    const original = new URL(ENGINES[key])
    const [param] = original.searchParams.keys()
    if (
      host !== original.hostname.replace(/^www\./, '') ||
      url.pathname !== original.pathname ||
      url.searchParams.get(param) !== '%s'
    )
      continue
    if (stock || url.searchParams.size === 1) return key
  }
  return
}

export type EditedEngine = { engine: SearchEngine; name: string; keyword: string }

// Chromium can exchange two built-in keywords, including via a third
// temporary keyword. Resolve the saved set together. If a collision
// leaves an engine untouched, its original keyword is reserved again.
export function compatibleEngineEdits(edits: EditedEngine[]) {
  if (!edits.length) return edits
  const stock = engineRows({})
  let candidates = edits
  for (;;) {
    const changed = new Set(candidates.map((a) => a.engine))
    const reserved = new Set(stock.filter((a) => !changed.has(a.engine)).map((a) => a.keyword))
    const next = candidates.filter((a) => !reserved.has(a.keyword))
    if (next.length === candidates.length) return candidates
    candidates = next
  }
}

// Only an explicit keyword can open a fixed destination. The Profile's
// default provider still needs a term slot and a stable HTTPS origin.
export function shortcutTemplate(raw: unknown, keyword: string, locale?: string) {
  if (typeof raw !== 'string') return
  const search = searchTemplate(raw, locale)
  if (search) return search.template
  const fixed = fixedAddress(raw)
  return fixed?.startsWith('https://') && fixedKeyword(keyword) ? fixed : undefined
}

export function customSearch(provider: Dict, locale?: string) {
  if (provider.search_url_post_params) return
  const endpoint = searchTemplate(provider.url, locale)
  if (!endpoint) return
  const host = new URL(endpoint.origin).hostname
  const name = label(provider.short_name, 80) || host.slice(0, 80)
  const keyword = label(provider.keyword, 81).toLowerCase()
  return {
    ...endpoint,
    name,
    keyword: keyword && !/\s/.test(keyword) && keyword.length <= 80 ? keyword : host.slice(0, 80),
  }
}

export function includeDefaultSearch(
  entries: SiteSearch[],
  candidate: ReturnType<typeof customSearch>,
  hasSearchList: boolean,
  aliases: EditedEngine[],
) {
  if (!candidate || entries.some((s) => s.template === candidate.template)) return
  // Preferences can contain a default that Web Data does not list. Keep it
  // available for review without overriding an unrelated user's shortcut.
  const occupied = new Set(
    (hasSearchList ? entries : [...entries, ...siteSearches()]).map((s) => s.keyword),
  )
  for (const edit of aliases) occupied.add(edit.keyword)
  let keyword = candidate.keyword
  for (let n = 2; occupied.has(keyword); n++) keyword = candidate.keyword.slice(0, 72) + '-' + n
  entries.push({
    id: uid(),
    name: candidate.name,
    template: candidate.template,
    keyword,
    inactive: true,
  })
}

export function reviewSearchShortcuts(
  entries: SiteSearch[],
  candidate: ReturnType<typeof customSearch>,
): SwitchSearchShortcut[] {
  // Match the exact row that prepareSwitch will promote if the user
  // approves a custom default. Two aliases can point at the same site.
  const offered = candidate && entries.find((s) => s.template === candidate.template)
  return entries.map((site): SwitchSearchShortcut => {
    // All templates come from shortcutTemplate or customSearch and
    // have a fixed HTTPS origin. A keyword can itself be a pasted URL.
    const { keyword } = site
    const hide = /[\/\\?#=\p{Bidi_Control}\p{Cc}]/u.test(keyword) || keyword.includes('@', 1)
    return {
      id: site.id,
      origin: new URL(site.template).origin,
      ...(!hide && { keyword }),
      ...(!site.template.includes('%s') && { fixed: true }),
      ...(site.inactive && { inactive: true }),
      ...(offered === site && { defaultCandidate: true }),
    }
  })
}
