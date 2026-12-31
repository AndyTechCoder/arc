import type { Profile } from './types'
import { webURL } from './webURL'

export type PatternBlocks = Record<string, string[]>
// Per-pattern, per-permission absolute expiry in Unix milliseconds.
// Keep these independent from permanent rules even in older saved copies.
export type TimedSiteBlocks = Record<string, Record<string, number>>
export const patternLimit = 10_000

// Chromium's preference format differs from entering a URL in Settings.
// An omitted scheme or port in the preference is a wildcard. Keep this
// distinction explicit in the canonical keys and in the exception list.
export function contentPattern(input: string): { origin: string } | { pattern: string } | undefined {
  if (!input || input.length > 2048 || /[\\?#,%@\s\p{Cc}\p{Bidi_Control}]/u.test(input)) return
  const match =
    /^(?:(https?|\*):\/\/)?(\[\*\.\])?(\*|\[[a-f\d:.]+\]|[^/:*\[\]]+)(?::(\*|\d{1,5}))?\/?$/i.exec(input)
  if (!match) return
  const scheme = match[1]?.toLowerCase() ?? '*'
  const family = !!match[2]
  const port = match[4] ?? '*'
  if (port !== '*' && (Number(port) > 65535 || String(Number(port)) !== port)) return
  const any = match[3] === '*'
  if (any && (family || (scheme === '*' && port === '*'))) return
  const host = any ? '*' : webURL('https://' + match[3])?.hostname.replace(/\.+$/, '')
  if (!host || host.length > 253 || host.startsWith('.') || host.includes('..')) return
  const ipv6 = host.startsWith('[')
  const ipv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host)
  if (family && (ipv4 || ipv6)) return
  if (!any && !ipv6 && host.split('.').some((label) => !/^[a-z0-9_-]{1,63}$/.test(label))) return
  if (ipv4 && host !== match[3]) return
  if (!any && !family && scheme !== '*' && port !== '*') {
    const url = webURL(scheme + '://' + host + ':' + port)
    if (url) return { origin: url.origin }
    return
  }
  return { pattern: scheme + '://' + (family ? '[*.]' : '') + host + ':' + port }
}

// Look up host suffixes on label boundaries. Work per request depends on
// the number of labels in the address, even with thousands of exceptions.
export function patternKeys(origin: string) {
  const url = webURL(origin)
  if (!url || url.hostname.length > 254) return []
  const host = url.hostname.replace(/\.+$/, '')
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  const scheme = url.protocol.slice(0, -1)
  // Exact origins take precedence, followed by domain, port, scheme
  // and finally an extension's all-sites fallback.
  const canonical = url.origin
  const matched = [canonical]
  // A DNS root dot changes URL.origin. contentPattern strips it while
  // canonicalizing an exact origin, so include the equivalent key with
  // the default port omitted, just as URL.origin would.
  if (host && host !== url.hostname)
    matched.push(url.protocol + '//' + host + (url.port ? ':' + url.port : ''))
  function match(name: string) {
    for (const p of [port, '*']) {
      for (const s of [scheme, '*']) {
        const key = s + '://' + name + ':' + p
        if (key !== canonical) matched.push(key)
      }
    }
  }
  match(host)
  if (!host.startsWith('[') && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    let suffix = host
    while (suffix) {
      match('[*.]' + suffix)
      const dot = suffix.indexOf('.')
      if (dot === -1) break
      suffix = suffix.slice(dot + 1)
    }
  }
  match('*')
  matched.push('*')
  return matched
}

type SiteRules = Pick<Profile, 'blockedSitePatterns' | 'timedSiteBlocks'>

function validDeadline(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000
}

function activeKeys(
  rules: PatternBlocks | undefined,
  deadlines: TimedSiteBlocks | undefined,
  pattern: string,
  now: number,
) {
  const keys = rules?.[pattern]
  const timed = deadlines?.[pattern]
  if (!timed || typeof timed !== 'object' || Array.isArray(timed)) return keys
  const extra = Object.keys(timed).filter(
    (key) => validDeadline(timed[key]) && timed[key] > now && !keys?.includes(key),
  )
  if (!extra.length) return keys
  return keys ? [...keys, ...extra] : extra
}

// For Settings lists only. The request path below checks matching host suffixes
// without scanning every site or waiting for the expiration timer to run.
export function activeSiteBlocks(p: SiteRules, now = Date.now()): PatternBlocks {
  if (!p.timedSiteBlocks) return p.blockedSitePatterns ?? {}
  const result = { ...p.blockedSitePatterns }
  for (const pattern of Object.keys(p.timedSiteBlocks)) {
    const keys = activeKeys(p.blockedSitePatterns, p.timedSiteBlocks, pattern, now)
    if (keys?.length) result[pattern] = keys
  }
  return result
}

export function matchingBlocks(
  rules: PatternBlocks | undefined,
  origin: string,
  deadlines?: TimedSiteBlocks,
  now = Date.now(),
) {
  const matched: [string, string[]][] = []
  if (rules || deadlines)
    for (const key of patternKeys(origin)) {
      const blocks = activeKeys(rules, deadlines, key, now)
      if (Array.isArray(blocks)) matched.push([key, blocks])
    }
  return matched
}

export function blockedAt(p: Profile | undefined, origin: string) {
  const defaults = p?.blockedPermissions
  if (!p?.blockedSitePatterns && !p?.timedSiteBlocks) return defaults
  const rows = matchingBlocks(p.blockedSitePatterns, origin, p.timedSiteBlocks)
  return rows.length ? [...(defaults ?? []), ...rows.flatMap(([, blocks]) => blocks)] : defaults
}

export function nextSiteBlockExpiry(p: SiteRules) {
  let next = Infinity
  if (p.timedSiteBlocks && (typeof p.timedSiteBlocks !== 'object' || Array.isArray(p.timedSiteBlocks)))
    return 0
  if (p.timedSiteBlocks)
    for (const entry of Object.values(p.timedSiteBlocks)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return 0
      for (const until of Object.values(entry)) {
        if (!validDeadline(until)) return 0
        if (until < next) next = until
      }
    }
  return next
}

export function expireSiteBlocks(p: SiteRules, now: number) {
  const rules = p.timedSiteBlocks
  if (!rules) return
  if (typeof rules !== 'object' || Array.isArray(rules)) {
    delete p.timedSiteBlocks
    return
  }
  for (const [pattern, entries] of Object.entries(rules)) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      delete rules[pattern]
      continue
    }
    for (const [key, until] of Object.entries(entries))
      if (!validDeadline(until) || until <= now) delete entries[key]
    if (!Object.keys(entries).length) delete rules[pattern]
  }
  if (!Object.keys(rules).length) delete p.timedSiteBlocks
}

export function setPatternBlock(p: Profile, pattern: string, key: string, block: boolean) {
  // A fresh user decision replaces a timer. It must not be reversed later.
  const deadlines = p.timedSiteBlocks
  if (deadlines?.[pattern]) {
    delete deadlines[pattern][key]
    if (!Object.keys(deadlines[pattern]).length) delete deadlines[pattern]
    if (!Object.keys(deadlines).length) delete p.timedSiteBlocks
  }
  if (block) {
    const names = ((p.blockedSitePatterns ??= {})[pattern] ??= [])
    if (!names.includes(key)) names.push(key)
    return
  }
  const rules = p.blockedSitePatterns
  if (!rules?.[pattern]) return
  const rest = rules[pattern].filter((name) => name !== key)
  if (rest.length) rules[pattern] = rest
  else delete rules[pattern]
  if (!Object.keys(rules).length) delete p.blockedSitePatterns
}
