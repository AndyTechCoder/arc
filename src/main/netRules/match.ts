import { getDomain } from 'tldts'
import { RE2JS } from 're2js'
import type { PublicFiles } from './publicFiles'
import { rewriteFor, type Rewrite } from './redirect'
import { additionalPolicies, type FramePolicy } from './policy'

// Only the browser's own worker sees requests. No request URLs or matches
// are sent to the package whose rules are being applied.
export interface RequestFacts {
  url: string
  type: string
  method: string
  initiator?: string
  top?: string
  tab: number
  headers?: Record<string, string[]>
}

type Dict = Record<string, unknown>
export const record = (value: unknown): value is Dict =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const types = new Set([
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'webtransport',
  'webbundle',
  'other',
])
const methods = new Set([
  'get',
  'head',
  'post',
  'put',
  'delete',
  'connect',
  'options',
  'trace',
  'patch',
  'other',
])
const site = (host: string) => getDomain(host, { allowPrivateDomains: true }) ?? host

function* suffixes(host: string) {
  while (host) {
    yield host
    const dot = host.indexOf('.')
    if (dot === -1) return
    host = host.slice(dot + 1)
  }
}

function domains(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length) throw Error()
  return new Set(
    raw.map((part) => {
      if (
        typeof part !== 'string' ||
        part.length > 255 ||
        !/^[a-z0-9_:\[\]-]+(?:\.[a-z0-9_-]+)*$/i.test(part)
      )
        throw Error()
      return part.toLowerCase()
    }),
  )
}

function member(raw: unknown, possible: Set<string>) {
  if (!Array.isArray(raw) || !raw.length || !raw.every((x) => possible.has(x))) throw Error()
  return new Set<string>(raw)
}

function tabs(raw: unknown, session: boolean) {
  if (!session || !Array.isArray(raw) || !raw.length || !raw.every(Number.isSafeInteger)) throw Error()
  return new Set<number>(raw)
}

function includesDomain(names: Set<string>, host: string) {
  for (const suffix of suffixes(host)) if (names.has(suffix)) return true
  return false
}

export function requestFacts(input: RequestFacts) {
  if (input.url.length > 65536) return
  const destination = URL.parse(input.url)
  if (!destination || !/^(?:https?|wss?):$/.test(destination.protocol)) return
  const anchor = destination.hash
  const canRedirect =
    !destination.username &&
    !destination.password &&
    /^https?:$/.test(destination.protocol) &&
    /^(GET|HEAD)$/i.test(input.method)
  destination.hash = destination.username = destination.password = ''
  const url = destination.href
  const host = destination.hostname
  const initiator = (input.initiator && URL.parse(input.initiator)?.hostname) || ''
  const top = input.type === 'main_frame' ? host : (input.top && URL.parse(input.top)?.hostname) || ''
  const method = input.method.toLowerCase()
  return {
    ...input,
    url,
    host,
    initiator,
    top,
    initiatorURL: input.initiator,
    anchor,
    canRedirect,
    method: methods.has(method) ? method : 'other',
    lower: url.toLowerCase(),
    offset: destination.protocol.length + 2,
    firstParty: !!initiator && site(initiator) === site(host),
  }
}

export type Request = NonNullable<ReturnType<typeof requestFacts>>

// Fallback for non-literal URL filters and regexFilter. Compiled inside
// the worker using linear-time RE2, never a package-supplied JS RegExp.
// Keep the cache bounded even for very large subscription lists.
const patterns = new Map<string, RE2JS | null>()
function pattern(raw: string, sensitive: boolean) {
  const key = Number(sensitive) + raw
  let value = patterns.get(key)
  if (value !== undefined) return value
  try {
    value = RE2JS.compile(raw, sensitive ? 0 : RE2JS.CASE_INSENSITIVE)
  } catch {
    value = null
  }
  if (patterns.size >= 256) patterns.delete(patterns.keys().next().value!)
  patterns.set(key, value)
  return value
}

type Test = (r: Request) => boolean
function urlTest(raw: string, sensitive: boolean): Test {
  const filter = sensitive ? raw : raw.toLowerCase()
  const exactHost = /^\|\|([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)\^$/.exec(filter)
  if (exactHost) {
    const host = exactHost[1]
    return (r) => r.host === host || r.host.endsWith('.' + host)
  }
  const domain = filter.startsWith('||')
  const left = filter.startsWith('|')
  const right = filter.endsWith('|') && filter.length > (domain ? 2 : 1)
  const body = filter.slice(domain ? 2 : left ? 1 : 0, right ? -1 : undefined)
  if (domain && body.startsWith('*')) throw Error()
  let match: (url: string) => boolean
  if (!/[*^]/.test(body)) {
    match =
      left && right
        ? (url) => url === body
        : left
          ? (url) => url.startsWith(body)
          : right
            ? (url) => url.endsWith(body)
            : (url) => url.includes(body)
  } else {
    const source =
      (left ? '^' : '') +
      body
        .split(/(\*+|\^)/)
        .map((token) =>
          token.startsWith('*') ? '.*' : token === '^' ? '(?:[^A-Za-z0-9_%.\\-]|$)' : RE2JS.quote(token),
        )
        .join('') +
      (right ? '$' : '')
    const literal = body.split(/[*^]/).reduce((a, b) => (a.length >= b.length ? a : b))
    match = (url) => url.includes(literal) && !!pattern(source, sensitive)?.test(url)
  }
  return (r) => {
    const url = sensitive ? r.url : r.lower
    if (!domain) return match(url)
    // || is relative to the beginning of a hostname label. Dots in a
    // path, query, port or the rest of the address never qualify.
    for (const suffix of suffixes(r.host)) {
      if (match(url.slice(r.offset + r.host.length - suffix.length))) return true
    }
    return false
  }
}

// Header values stay in the local worker. Only public response metadata
// can be matched by value. For custom non-sensitive headers the worker
// receives a presence bit only.
const metadata = new Set([
  'server',
  'cache-control',
  'content-type',
  'content-encoding',
  'content-length',
  'content-language',
  'accept-ranges',
  'vary',
  'link',
  'location',
])
function values(input: unknown) {
  if (input === undefined) return
  if (!Array.isArray(input) || !input.length || input.length > 64) throw Error()
  const filters = input.map((value) => {
    const token = string(value)
    const source = token
      .match(/\\.|./g)!
      .map((char) => (char === '*' ? '.*' : char === '?' ? '.?' : RE2JS.quote(char.at(-1)!)))
      .join('')
    return '^' + source + '$'
  })
  return (list: string[]) => filters.some((f) => list.some((v) => pattern(f, false)?.test(v)))
}
function headerTests(input: unknown, keys: Map<string, boolean>) {
  if (!Array.isArray(input) || !input.length || input.length > 64) throw Error()
  const entries = input.map((item) => {
    if (
      !record(item) ||
      Object.keys(item).some((k) => !['header', 'values', 'excludedValues'].includes(k))
    )
      throw Error()
    const name = string(item.header).toLowerCase()
    if (
      !/^[a-z0-9-]{1,128}$/.test(name) ||
      /cookie|auth|token|key|session|secret|account|credential|csrf|^x-chrome-/.test(name)
    )
      throw Error()
    const any = values(item.values)
    const exclude = values(item.excludedValues)
    if ((any || exclude) && !metadata.has(name)) throw Error()
    keys.set(name, !!(any || exclude || keys.get(name)))
    return (headers: Record<string, string[]>) => {
      const list = headers[name]
      return Object.hasOwn(headers, name) && (!exclude || !exclude(list)) && (!any || any(list))
    }
  })
  return (headers: Record<string, string[]>) => entries.some((entry) => entry(headers))
}

const fields = new Set([
  'responseHeaders',
  'excludedResponseHeaders',
  'urlFilter',
  'regexFilter',
  'isUrlFilterCaseSensitive',
  'resourceTypes',
  'excludedResourceTypes',
  'domains',
  'excludedDomains',
  'requestDomains',
  'excludedRequestDomains',
  'initiatorDomains',
  'excludedInitiatorDomains',
  'domainType',
  'requestMethods',
  'excludedRequestMethods',
  'tabIds',
  'excludedTabIds',
  'topDomains',
  'excludedTopDomains',
])
function string(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 2048 || !/^[\x20-\x7e]+$/.test(value))
    throw Error()
  return value
}

function condition(c: Dict, session: boolean) {
  // Ignoring just one predicate would silently widen the rule.
  if (Object.keys(c).some((k) => !fields.has(k))) throw Error()
  const tests: Test[] = []
  if (c.resourceTypes !== undefined) {
    const values = member(c.resourceTypes, types)
    tests.push((r) => values.has(r.type))
  } else if (c.excludedResourceTypes === undefined) tests.push((r) => r.type !== 'main_frame')
  if (c.excludedResourceTypes !== undefined) {
    const values = member(c.excludedResourceTypes, types)
    tests.push((r) => !values.has(r.type))
  }
  for (const field of ['requestMethods', 'excludedRequestMethods']) {
    if (c[field] === undefined) continue
    const values = member(c[field], methods)
    tests.push((r) => values.has(r.method) === (field === 'requestMethods'))
  }
  for (const field of ['tabIds', 'excludedTabIds']) {
    if (c[field] === undefined) continue
    const values = tabs(c[field], session)
    tests.push((r) => values.has(r.tab) === (field === 'tabIds'))
  }
  if (c.domainType !== undefined) {
    if (c.domainType !== 'firstParty' && c.domainType !== 'thirdParty') throw Error()
    const first = c.domainType === 'firstParty'
    tests.push((r) => r.firstParty === first)
  }
  let requests: Set<string> | undefined
  let initiators: Set<string> | undefined
  for (const [field, source] of [
    ['domains', 'initiator'],
    ['excludedDomains', 'initiator'],
    ['initiatorDomains', 'initiator'],
    ['excludedInitiatorDomains', 'initiator'],
    ['topDomains', 'top'],
    ['excludedTopDomains', 'top'],
    ['requestDomains', 'host'],
    ['excludedRequestDomains', 'host'],
  ] as const) {
    if (c[field] === undefined) continue
    const set = domains(c[field])
    const positive = !field.startsWith('excluded')
    if (field === 'requestDomains') requests = set
    if (field === 'domains' || field === 'initiatorDomains') initiators = set
    tests.push((r) => includesDomain(set, r[source]) === positive)
  }
  if (c.isUrlFilterCaseSensitive !== undefined && typeof c.isUrlFilterCaseSensitive !== 'boolean')
    throw Error()
  const sensitive = c.isUrlFilterCaseSensitive === true
  let filter: string | undefined
  if (c.urlFilter !== undefined) {
    if (c.regexFilter !== undefined) throw Error()
    filter = string(c.urlFilter)
    tests.push(urlTest(filter, sensitive))
  }
  if (c.regexFilter !== undefined) {
    const expression = string(c.regexFilter)
    tests.push((r) => pattern(expression, sensitive)?.test(r.url) ?? false)
  }
  const headers = new Map<string, boolean>()
  for (const key of ['responseHeaders', 'excludedResponseHeaders']) {
    if (c[key] === undefined) continue
    const test = headerTests(c[key], headers)
    tests.push((r) => !!r.headers && test(r.headers) === (key === 'responseHeaders'))
  }
  return { tests, requests, initiators, filter, headers }
}

const order = { redirect: 1, upgradeScheme: 2, block: 3, allowAllRequests: 4, allow: 5 }
export type Decision = { priority: number; action: keyof typeof order; redirectURL?: string }
type Rule = Decision & { tests: Test[]; response: boolean; rewrite?: Rewrite }
export function wins(next: Decision, prior?: Decision) {
  if (!prior || next.priority !== prior.priority) return !prior || next.priority > prior.priority
  return order[next.action] >= order[prior.action]
}
function add<K>(map: Map<K, Rule[]>, key: K, rule: Rule) {
  const found = map.get(key)
  if (found) found.push(rule)
  else map.set(key, [rule])
}
function gram(text: string, i: number) {
  return (
    (text.charCodeAt(i) << 24) |
    (text.charCodeAt(i + 1) << 16) |
    (text.charCodeAt(i + 2) << 8) |
    text.charCodeAt(i + 3)
  )
}

export class RequestRules {
  constructor(private files?: PublicFiles) {}
  private host = new Map<string, Rule[]>()
  private word = new Map<number, Rule[]>()
  private initiator = new Map<string, Rule[]>()
  private rest: Rule[] = []
  private policies: { priority: number; tests: Test[]; additions: FramePolicy[] }[] = []
  readonly headers = new Map<string, boolean>()
  size = 0

  get editsFrames() {
    return this.policies.length > 0
  }

  appendTo(request: Request, allowed: number, results: FramePolicy[]) {
    let count = 0
    for (const rule of this.policies) {
      if (results.length >= 128) break
      if (rule.priority > allowed && rule.tests.every((test) => test(request))) {
        results.push(...rule.additions)
        count++
      }
    }
    return count
  }

  add(input: unknown, session = false) {
    if (!record(input) || !record(input.action) || !record(input.condition)) return
    const priority = input.priority === undefined ? 1 : input.priority
    if (
      typeof priority !== 'number' ||
      !Number.isSafeInteger(priority) ||
      priority < 1 ||
      priority > 2147483647
    )
      return
    const action = input.action.type
    if (typeof action !== 'string' || (action !== 'modifyHeaders' && !Object.hasOwn(order, action)))
      return
    try {
      const rewrite = rewriteFor(input.action, this.files)
      const { requests, tests, initiators, filter, headers } = condition(input.condition, session)
      if ((action === 'redirect' || action === 'upgradeScheme') && (!rewrite || headers.size)) return
      if (
        action === 'allowAllRequests' &&
        (!Array.isArray(input.condition.resourceTypes) ||
          input.condition.resourceTypes.some((v) => v !== 'main_frame' && v !== 'sub_frame'))
      )
        return
      if (action === 'modifyHeaders') {
        const additions = additionalPolicies(input.action)
        if (!additions) return
        this.policies.push({ priority, tests, additions })
      }
      for (const [name, value] of headers) this.headers.set(name, value || !!this.headers.get(name))
      if (action === 'modifyHeaders') {
        this.size++
        return
      }
      const rule = { action, priority, tests, rewrite, response: headers.size > 0 } as Rule
      // Only index on a mandatory part of the condition. Verify every
      // test again for candidates so collisions never change a decision.
      const host =
        filter && /^\|\|([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)(?=[^a-z0-9_.*-]|\|$)/i.exec(filter)?.[1]
      const token = filter
        ?.toLowerCase()
        .split(/[*^|]/)
        .reduce((a, b) => (a.length >= b.length ? a : b))
      if (host) add(this.host, host.toLowerCase(), rule)
      else if (requests && requests.size <= 32) for (const key of requests) add(this.host, key, rule)
      else if (token && token.length >= 4) {
        // Prefer a rare literal to a prefix shared by many URLs, such
        // as "http" or "www.". Any four consecutive bytes will do.
        let key = gram(token, 0)
        let count = this.word.get(key)?.length ?? 0
        for (let i = 1; count > 0 && i < token.length - 3; i++) {
          const next = gram(token, i)
          const size = this.word.get(next)?.length ?? 0
          if (size < count) {
            key = next
            count = size
          }
        }
        add(this.word, key, rule)
      } else if (initiators && initiators.size <= 64)
        for (const key of initiators) add(this.initiator, key, rule)
      else this.rest.push(rule)
      this.size++
    } catch {
      /* Invalid rules must not become less specific. */
    }
  }

  decide(request: Request, prior?: Decision, inherited = false, hasAccess?: () => boolean) {
    let result = prior
    const check = (rules?: Rule[]) => {
      if (!rules) return
      for (const rule of rules) {
        if (inherited && rule.action !== 'allowAllRequests') continue
        // A response cannot retroactively match a new pre-request
        // block. Earlier allows still protect lower priority matches.
        if (
          rule.response !== !!request.headers &&
          (rule.response || rule.action === 'block' || rule.rewrite)
        )
          continue
        if (!wins(rule, result) || !rule.tests.every((test) => test(request))) continue
        if (rule.rewrite) {
          if (!request.canRedirect || (rule.action === 'redirect' && !hasAccess?.())) continue
          const redirectURL = rule.rewrite(request)
          if (redirectURL) result = { action: rule.action, priority: rule.priority, redirectURL }
        } else result = rule
      }
    }
    for (const name of suffixes(request.host)) check(this.host.get(name))
    if (this.initiator.size)
      for (const name of suffixes(request.initiator)) check(this.initiator.get(name))
    if (this.word.size) {
      const seen = new Set<number>()
      for (let i = 0; i < request.lower.length - 3; i++) {
        const word = gram(request.lower, i)
        if (this.word.has(word) && !seen.has(word)) {
          seen.add(word)
          check(this.word.get(word))
        }
      }
    }
    check(this.rest)
    return result
  }
}
