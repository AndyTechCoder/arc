import { createHash } from 'node:crypto'
import { webURL } from '../shared/urls'

export const commandLimit = 2048
export function queryHash(query: string) {
  return createHash('sha256').update(query.toLowerCase().trim()).digest('hex')
}

export interface CommandChoice {
  hash: string
  url: string
  touched: number
}
export interface CommandSource {
  name: string
  choices: CommandChoice[]
  switches?: Map<string, number[]>
}
export interface CommandPlan {
  sources: CommandSource[]
  skipped: number
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

// Swift dictionaries with non-string keys are alternating key/value arrays.
// Some versions use the same representation for the inner dictionary.
function* entries(value: unknown): Generator<[unknown, unknown]> {
  if (Array.isArray(value)) {
    for (let i = 0; i + 1 < value.length; i += 2) yield [value[i], value[i + 1]]
  } else yield* Object.entries(object(value))
}

function profileName(key: unknown) {
  const raw = object(key)
  const custom = object(raw.custom)
  const label =
    typeof key === 'string'
      ? key
      : raw.default === true
        ? 'Default'
        : (object(custom._0).directoryBasename ?? custom.directoryBasename ?? raw.directoryBasename)
  if (
    typeof label === 'string' &&
    label.trim() &&
    !/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(label)
  )
    return label.trim().slice(0, 96)
  return undefined
}

// A pick can only promote a web address already offered for this query.
// Never translate a stored action, search string, file path or tab identity.
function address(raw: unknown) {
  const archetype = object(object(raw).archetype)
  const item = object(object(archetype.associatedValues).associatedValue0)
  if (archetype.type === 'chromiumArchetype') {
    if (
      typeof item.type !== 'string' ||
      !['chromiumHistory', 'chromiumNavigateWhatYouTyped', 'chromiumNavigateSuggestion'].includes(
        item.type,
      )
    )
      return
  } else if (archetype.type !== 'topDomain' && archetype.type !== 'tab') return
  const url = item.url || object(item.associatedValues).url || item.originalURL
  if (typeof url !== 'string' || /[\\\s\x00-\x1f]/.test(url) || url.length > 2048) return
  const href = webURL(url)?.href
  return href && href.length <= 2048 ? href : undefined
}

// The guided switch has a current sidebar to resolve these IDs against.
// The standalone choices importer has no such mapping and ignores them.
function recentSwitches(value: unknown, now: number) {
  const switches = new Map<string, number[]>()
  const repeated = new Set<string>()
  for (const [key, buffer] of entries(value)) {
    if (switches.size + repeated.size >= 100_000) break
    const id = typeof key === 'string' ? key : object(key).rawValue
    const elements = object(buffer).elements
    if (
      typeof id !== 'string' ||
      !id ||
      id.length > 256 ||
      /[\s\\/\x00-\x1f]/.test(id) ||
      !Array.isArray(elements) ||
      elements.length > 100
    )
      continue
    const tab = /^[a-f0-9-]{36}$/i.test(id) ? id.toLowerCase() : id
    if (repeated.has(tab)) continue
    if (switches.delete(tab)) {
      repeated.add(tab)
      continue
    }
    const times = new Set<number>()
    for (const seconds of elements) {
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) continue
      const time = Math.round((seconds + 978307200) * 1000)
      if (time <= now) times.add(time)
    }
    if (times.size) switches.set(tab, [...times].sort((a, b) => b - a).slice(0, 10))
  }
  return switches
}

export function readCommandChoices(
  text: string,
  now = Date.now(),
  { switches = false } = {},
): CommandPlan {
  const root = object(JSON.parse(text.replace(/^\uFEFF/, '')))
  if (root.version !== undefined && root.version !== 1)
    throw Error('Unrecognized Arc ranking file version.')
  const sources: CommandSource[] = []
  let skipped = 0
  for (const [key, group] of entries(root.dataByProfile)) {
    if (!profileName(key) && !Object.hasOwn(object(key), 'custom')) continue
    const profile = object(group)
    const byHash = new Map<string, CommandChoice>()
    for (const [query, pick] of entries(profile.queriesToSelectedArchetype)) {
      const url = address(pick)
      if (!url || typeof query !== 'string' || !query.trim() || query.trim().length > 128) {
        skipped++
        continue
      }
      const hash = queryHash(query)
      // Foundation stores seconds since January 1, 2001. Keep undated
      // entries after the dated ones and never move a pick into the future.
      const seconds = object(pick).selectedAt
      const touched =
        typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
          ? Math.min(now, Math.round((978307200 + seconds) * 1000))
          : 0
      const old = byHash.get(hash)
      if (old) skipped++
      if (!old || old.touched < touched) byHash.set(hash, { hash, url, touched })
    }
    const directory = profileName(key)
    const recent =
      switches && directory && !(object(key).custom && object(key).default)
        ? recentSwitches(profile.recentlySwitchedToTabs, now)
        : undefined
    if (!byHash.size && !recent?.size) continue
    const name = directory ?? 'Unnamed Profile ' + (sources.length + 1)
    const choices = [...byHash.values()].sort((a, b) => b.touched - a.touched)
    skipped += Math.max(0, choices.length - commandLimit)
    sources.push({
      name,
      choices: choices.slice(0, commandLimit),
      ...(recent?.size ? { switches: recent } : {}),
    })
  }
  // Duplicate Profile entries give conflicting provenance for recent tabs.
  if (switches) {
    const seen = new Map<string, CommandSource>()
    for (const source of sources) {
      const earlier = seen.get(source.name)
      if (earlier) {
        delete earlier.switches
        delete source.switches
      } else seen.set(source.name, source)
    }
  }
  if (!sources.length) throw Error('This file has no supported Command Bar choices.')
  return { sources, skipped }
}
