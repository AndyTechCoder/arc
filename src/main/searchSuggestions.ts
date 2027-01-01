import type { Session } from 'electron'
import type { SearchSuggestion } from '../shared/bridge'
import type { SearchEngine } from '../shared/types'
import { limitedBody } from '../shared/linkMetadata'
import { asAddress } from '../shared/urls'
import { publicPreviewURL } from './publicPreview'

const endpoints: Partial<Record<SearchEngine, string>> = {
  Google: 'https://suggestqueries.google.com/complete/search?client=chrome&q=',
  Bing: 'https://api.bing.com/osjson.aspx?query=',
  DuckDuckGo: 'https://duckduckgo.com/ac/?type=list&q=',
}

function line(raw: unknown) {
  return typeof raw === 'string' &&
    raw.length <= 512 &&
    !/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(raw)
    ? raw.trim()
    : ''
}

// The same endpoint also returns answer-looking QUERY strings without
// a type. Only accept the explicit Chromium calculator result, paired
// with this exact input. Accept only a short numeric value and units.
function calculator(text: string) {
  const value = text.replace(/^= +/, '')
  if (value.length > 64) return
  const numeric = /^[+−-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+−-]?\d+)?/
  const start = numeric.exec(value)?.[0]
  if (!start) return
  const unit = value.slice(start.length)
  if (unit && !/^ [\p{L}°%²³]+(?:(?: | ?\/ ?)[\p{L}°%²³]+){0,4}$/u.test(unit)) return
  return value
}

// Text from the network remains a search, even if it looks like a hostname.
// Only an explicit navigation suggestion can produce a destination. Derive
// the visible address and the target from the same validated web URL.
export function readSuggestions(
  engine: SearchEngine,
  body: unknown,
  query?: string,
): SearchSuggestion[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return []
  const labels = Array.isArray(body[2]) ? body[2] : []
  const types = engine === 'Google' ? body[4]?.['google:suggesttype'] : undefined
  const items: SearchSuggestion[] = []
  let hasAnswer = false
  const seen = new Set<string>()
  for (const [index, raw] of body[1].slice(0, 32).entries()) {
    const text = line(raw)
    if (!text) continue
    const type = Array.isArray(types) ? types[index] : undefined
    const navigate = type === 'NAVIGATION' || type === 'PERSONALIZED_NAVIGATION'
    if (type === 'CALCULATOR') {
      if (!query || query !== body[0] || hasAnswer) continue
      const value = calculator(text)
      if (!value) continue
      items.push({ calculator: value })
      hasAnswer = true
    } else if (navigate) {
      if (/[\s\\]/u.test(text)) continue
      const address = asAddress(text)
      if (!address || !publicPreviewURL(address) || seen.has(address)) continue
      seen.add(address)
      const title = line(labels[index])
      items.push({ url: address, ...(title && { title }) })
    } else {
      const key = text.toLowerCase()
      if (seen.has(key) || /^(?!https?:)[a-z][\w+.-]*:|^[/\\]/i.test(text)) continue
      seen.add(key)
      items.push(text)
    }
    if (items.length === 5) break
  }
  return items
}

export async function fetchSuggestions(
  ses: Session,
  engine: SearchEngine,
  query: string,
  signal: AbortSignal,
) {
  const endpoint = endpoints[engine]
  if (!endpoint) return []
  try {
    const response = await ses.fetch(endpoint + encodeURIComponent(query), {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(1700)]),
    })
    const body = await limitedBody(response, 128 * 1024)
    if (!body || signal.aborted) return []
    return readSuggestions(
      engine,
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
      query,
    )
  } catch {
    return []
  }
}
