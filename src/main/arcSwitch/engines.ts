import type { Dict } from '../../shared/arcFormat'
import { fixedKeyword, siteSearches } from '../../shared/search'
import type { SiteSearch } from '../../shared/types'
import { fixedAddress } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { searchTemplate } from '../openSearch'
import { label } from './files'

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
) {
  if (!candidate || entries.some((s) => s.template === candidate.template)) return
  // Preferences can contain a default that Web Data does not list. Keep it
  // available for review without overriding an unrelated user's shortcut.
  const occupied = new Set(
    (hasSearchList ? entries : [...entries, ...siteSearches()]).map((s) => s.keyword),
  )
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
