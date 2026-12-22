import { webURL } from './urls'

export const maxActiveSites = 1000
export const maxSiteLength = 10 * 1024

type Site = {
  label: string
  host: string
  exact: boolean
  scheme: string
  port: string
  path: string
  query: [string, string][]
}

// Chromium performance exceptions use URL matcher rules. A plain hostname
// includes its subdomains. A leading dot selects exactly that hostname.
// Limit this to web documents, and keep imports and the editor on one parser.
function parse(value: unknown): Site | undefined {
  if (typeof value !== 'string' || value.length > maxSiteLength || !value.isWellFormed()) return
  const label = value.trim()
  if (!label || /[\s\\#\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(label)) return
  const scheme = label.match(/^https?:\/\//i)?.[0].toLowerCase() ?? ''
  const rest = label.slice(scheme.length)
  const authority = rest.split(/[/?]/, 1)[0]
  const parts = /^(\.|\*\.|\[\*\.\])?(\[[a-f\d:.]+\]|[^@:%[\]]+)(?::([0-9]{1,5}))?$/i.exec(authority)
  if (!parts) return
  const [, prefix, raw, number] = parts
  const exact = prefix === '.'
  if (number && (+number < 1 || +number > 65535)) return
  const port = number ? String(Number(number)) : ''
  if (raw.startsWith('.') || raw.includes('..') || (raw.includes('*') && (raw !== '*' || prefix))) return
  const suffix = rest.slice(authority.length)
  const test = webURL((scheme || 'https://') + raw + suffix)
  if (!test) return
  const host = test.hostname.replace(/\.$/, '')
  if (
    host !== '*' &&
    !host.startsWith('[') &&
    (host.length > 253 || host.split('.').some((label) => !/^[a-z0-9_][a-z0-9_-]{0,62}$/i.test(label)))
  )
    return
  const path = test.pathname === '/' ? '' : test.pathname
  if (path.includes('*')) return
  const query = [...test.searchParams]
  if (query.length > 128 || query.some(([k]) => !k)) return
  const canonical = scheme + (exact ? '.' : '') + host + (port ? ':' + port : '') + path + test.search
  if (canonical.length > maxSiteLength) return
  return { label: canonical, host, exact, scheme, port, path, query }
}

export function activeSiteRule(value: unknown) {
  return parse(value)?.label
}

export function activeSites(values: unknown) {
  const result = new Set<string>()
  if (Array.isArray(values)) {
    for (const raw of values) {
      const rule = activeSiteRule(raw)
      if (rule) result.add(rule)
      if (result.size === maxActiveSites) break
    }
  }
  return [...result]
}

// Workspaces are immutable between commits. Compile once per exception list.
// Only inspect rules attached to the document's hostname or an ancestor.
const compiled = new WeakMap<readonly string[], Map<string, Site[]>>()
function index(rules: readonly string[]) {
  const cached = compiled.get(rules)
  if (cached) return cached
  const map = new Map<string, Site[]>()
  for (const text of rules.slice(0, maxActiveSites)) {
    const site = parse(text)
    if (!site) continue
    const list = map.get(site.host)
    if (list) list.push(site)
    else map.set(site.host, [site])
  }
  compiled.set(rules, map)
  return map
}

export function alwaysActive(url: URL, rules?: readonly string[]) {
  if (!Array.isArray(rules) || !rules.length) return false
  const map = index(rules)
  const host = url.hostname.replace(/\.$/, '')
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  function matches(key: string) {
    return map.get(key)?.some((site) => {
      if (
        (site.exact && key !== host) ||
        (site.scheme && site.scheme !== url.protocol + '//') ||
        (site.port && site.port !== port) ||
        !url.pathname.startsWith(site.path)
      )
        return false
      return site.query.every(([name, value]) => {
        const values = url.searchParams.getAll(name)
        return (
          values.length > 0 &&
          (!value ||
            values.every((actual) =>
              value.endsWith('*') ? actual.startsWith(value.slice(0, -1)) : actual === value,
            ))
        )
      })
    })
  }
  if (matches(host) || matches('*')) return true
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) return false
  for (let dot = host.indexOf('.'); dot >= 0; dot = host.indexOf('.', dot + 1)) {
    if (matches(host.slice(dot + 1))) return true
  }
  return false
}
