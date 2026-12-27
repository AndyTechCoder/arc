// An extension registers filters for individual listeners, even in a single
// worker. Keep the matching local to that extension. The main process checks
// the permission and the Profile before it ever sends a navigation.
import { RE2JS } from 're2js'

type Test = (url: URL) => boolean
type Listener = (...args: unknown[]) => void
type Signal = (receive: Listener) => () => void

const invalid = (): never => {
  throw new TypeError('Invalid webNavigation URL filter.')
}

function criterion(field: string, value: unknown): Test {
  if (field === 'schemes') {
    if (
      !Array.isArray(value) ||
      !value.every((s) => typeof s === 'string' && /^[a-z][a-z0-9+.-]*$/.test(s))
    )
      return invalid()
    const schemes = new Set(value)
    return (u) => schemes.has(u.protocol.slice(0, -1))
  }
  if (field === 'ports') {
    if (!Array.isArray(value)) return invalid()
    const ranges = value.map((v) => {
      const pair = Array.isArray(v) ? v : [v, v]
      if (
        pair.length !== 2 ||
        !pair.every((n) => Number.isInteger(n) && n >= 0 && n <= 65535) ||
        pair[1] < pair[0]
      )
        return invalid()
      return [pair[0], pair[1]]
    })
    return (u) => {
      const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80))
      return ranges.some(([min, max]) => port >= min && port <= max)
    }
  }
  if (typeof value !== 'string') return invalid()
  if (field === 'urlMatches' || field === 'originAndPathMatches') {
    // Use linear-time RE2 on untrusted, arbitrarily long page addresses.
    let pattern: RE2JS
    try {
      pattern = RE2JS.compile(value)
    } catch {
      return invalid()
    }
    return field === 'urlMatches'
      ? (u) => pattern.test(u.href)
      : (u) => pattern.test(u.origin + u.pathname)
  }
  const match = /^(host|path|query|url)(Equals|Prefix|Suffix|Contains)$/.exec(field)
  if (!match) return invalid()
  const [, part, op] = match
  let text = value
  let method = op
  if (part === 'query' && text.startsWith('?')) {
    text = text.slice(1)
    if (op === 'Contains') method = 'Prefix'
    if (op === 'Suffix') method = 'Equals'
  }
  if (part === 'host' && (op === 'Prefix' || op === 'Equals') && !text.startsWith('.')) text = '.' + text
  return (u) => {
    const source =
      part === 'host'
        ? '.' + u.hostname
        : part === 'path'
          ? u.pathname
          : part === 'query'
            ? u.search.slice(1)
            : u.href
    if (method === 'Prefix') return source.startsWith(text)
    if (method === 'Suffix') return source.endsWith(text)
    if (method === 'Contains') return source.includes(text)
    return source === text
  }
}

export function navigationFilter(input?: unknown): Test {
  if (input === undefined) return () => true
  if (!input || typeof input !== 'object' || !('url' in input) || !Array.isArray(input.url))
    return invalid()
  const alternatives = input.url.map((rule: unknown) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return invalid()
    return Object.entries(rule).map(([field, value]) => criterion(field, value))
  })
  return (url) => !alternatives.length || alternatives.some((tests) => tests.every((test) => test(url)))
}

function navigationEvent(subscribe: Signal) {
  const listeners = new Map<Listener, Test>()
  let stop: (() => void) | undefined
  function deliver(detail: unknown) {
    if (!detail || typeof detail !== 'object' || !('url' in detail) || typeof detail.url !== 'string')
      return
    const url = URL.parse(detail.url)
    if (!url) return
    url.hash = ''
    for (const [receive, matches] of [...listeners]) {
      try {
        if (matches(url)) receive(detail)
      } catch (error) {
        console.error(error)
      }
    }
  }
  return (listener: Listener, filters?: unknown) => {
    const filter = navigationFilter(filters)
    listeners.set(listener, filter)
    stop ??= subscribe(deliver)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        stop?.()
        stop = undefined
      }
    }
  }
}

export function navigationSignals(signal: (name: string) => Signal) {
  const names = [
    'onBeforeNavigate',
    'onCommitted',
    'onDOMContentLoaded',
    'onCompleted',
    'onErrorOccurred',
    'onCreatedNavigationTarget',
    'onHistoryStateUpdated',
    'onReferenceFragmentUpdated',
  ]
  return Object.fromEntries(
    names.map((name) => [name, navigationEvent(signal('webNavigation.' + name))] as const),
  )
}
