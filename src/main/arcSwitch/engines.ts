import type { Dict } from '../../shared/arcFormat'
import { siteSearches } from '../../shared/search'
import type { SiteSearch } from '../../shared/types'
import { searchOrigin } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { label } from './files'

// A portable shortcut is a single HTTPS GET with a fixed origin. Do not copy
// another browser's suggestion endpoint or try to interpret vendor macros.
export function searchTemplate(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 4096) return
  const template = raw.replaceAll('{searchTerms}', '%s')
  if (/[{}]/.test(template)) return
  const origin = searchOrigin(template)
  if (!origin?.startsWith('https://')) return
  return { origin, template }
}

export function customSearch(provider: Dict) {
  if (provider.search_url_post_params) return
  const endpoint = searchTemplate(provider.url)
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

export function includeDefaultSearch(entries: SiteSearch[], candidate: ReturnType<typeof customSearch>) {
  if (!candidate || entries.some((s) => s.template === candidate.template)) return
  // Preferences can contain a default that Web Data does not list. Keep it
  // available for review without overriding an unrelated user's shortcut.
  const occupied = new Set([...entries, ...siteSearches()].map((s) => s.keyword))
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
