import { createHash } from 'node:crypto'
import { webURL } from '../shared/urls'
import { commandsById } from '../shared/commands'
import { directoryName } from './arcSwitch/files'
import { menuCommand } from './arcSwitch/menuCommands'

export const commandLimit = 2048
export function queryHash(query: string) {
  return createHash('sha256').update(query.toLowerCase().trim()).digest('hex')
}

export interface CommandChoice {
  hash: string
  url: string
  touched: number
}
export interface ActionUsage {
  id: string
  uses: number
  times: number[]
}
export interface CommandSource {
  name: string
  choices: CommandChoice[]
  switches?: Map<string, number[]>
  actions?: ActionUsage[]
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

// A display label may be shortened or supplied by the user in the standalone
// picker. Assigning activity automatically needs the full, exact directory.
function rankingOwner(key: unknown) {
  if (typeof key === 'string') return directoryName(key) ? key : undefined
  const raw = object(key)
  if (Object.hasOwn(raw, 'default'))
    return raw.default === true &&
      !Object.hasOwn(raw, 'custom') &&
      !Object.hasOwn(raw, 'directoryBasename')
      ? 'Default'
      : undefined
  const custom = object(raw.custom)
  const names = [
    raw.directoryBasename,
    custom.directoryBasename,
    object(custom._0).directoryBasename,
  ].filter((n) => n !== undefined)
  const [name] = names
  return names.length === 1 &&
    typeof name === 'string' &&
    directoryName(name) &&
    !(name === 'Default' && Object.hasOwn(raw, 'custom'))
    ? name
    : undefined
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

function recentTimes(elements: unknown[], now: number) {
  const times = new Set<number>()
  for (const seconds of elements) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) continue
    const time = Math.round((seconds + 978307200) * 1000)
    if (time <= now) times.add(time)
  }
  return [...times].sort((a, b) => a - b)
}

// Arc's typeTravel dedup keys can also describe a particular folder,
// extension or document. Keep only a fixed command from our own catalog.
// No source text, target, URL or shortcut binding belongs in these rows.
function actionUsage(raw: unknown, now: number) {
  const actions = new Map<string, ActionUsage>()
  const repeated = new Set<string>()
  let skipped = 0,
    examined = 0
  for (const [key, record] of entries(raw)) {
    if (++examined > 8192) {
      skipped++
      break
    }
    const candidate = object(key)
    const payload = object(candidate.typeTravel)
    const command = payload._0
    const id = typeof command === 'string' && command.length <= 128 ? menuCommand(command) : ''
    const { frequency, executed } = object(record)
    const elements = object(executed).elements
    if (
      Object.keys(candidate).length !== 1 ||
      Object.keys(payload).length !== 1 ||
      !commandsById.has(id) ||
      repeated.has(id) ||
      typeof frequency !== 'number' ||
      !Number.isSafeInteger(frequency) ||
      frequency < 1 ||
      frequency > 0x7fffffff ||
      !Array.isArray(elements) ||
      elements.length > 100
    ) {
      skipped++
      continue
    }
    const times = recentTimes(elements, now).slice(-15)
    if (!times.length || times.length > frequency) {
      skipped++
      continue
    }
    // Never inflate a count when two source IDs map to the same action.
    if (actions.delete(id)) {
      repeated.add(id)
      skipped += 2
      continue
    }
    actions.set(id, { id, uses: frequency, times })
  }
  return { entries: [...actions.values()], skipped }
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
    const times = recentTimes(elements, now)
    if (times.length) switches.set(tab, times.slice(-10).reverse())
  }
  return switches
}

export function readCommandChoices(
  text: string,
  now = Date.now(),
  { switches = false, actions = false } = {},
): CommandPlan {
  const root = object(JSON.parse(text.replace(/^\uFEFF/, '')))
  if (root.version !== undefined && root.version !== 1 && root.version !== 2)
    throw Error('Unrecognized Arc ranking file version.')
  const sources: CommandSource[] = []
  let skipped = 0
  const guided = switches || actions
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const [key, group] of entries(root.dataByProfile)) {
    const directory = guided ? rankingOwner(key) : profileName(key)
    if (guided) {
      // Even an empty or unsupported group with the same directory makes
      // automatic assignment ambiguous. Count the key before reading rows.
      if (!directory || seen.has(directory)) {
        if (directory) repeated.add(directory)
        skipped++
        continue
      }
      seen.add(directory)
    } else if (!directory && !Object.hasOwn(object(key), 'custom')) continue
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
    const recent = switches ? recentSwitches(profile.recentlySwitchedToTabs, now) : undefined
    const usage = actions ? actionUsage(profile.typeTravelUsage, now) : undefined
    skipped += usage?.skipped ?? 0
    if (!byHash.size && !recent?.size && !usage?.entries.length) continue
    const name = directory ?? 'Unnamed Profile ' + (sources.length + 1)
    const choices = [...byHash.values()].sort((a, b) => b.touched - a.touched)
    skipped += Math.max(0, choices.length - commandLimit)
    sources.push({
      name,
      choices: choices.slice(0, commandLimit),
      ...(recent?.size ? { switches: recent } : {}),
      ...(usage?.entries.length && { actions: usage.entries }),
    })
  }
  const unique = sources.filter((s) => !repeated.has(s.name))
  if (!unique.length) throw Error('This file has no supported Command Bar choices.')
  return { sources: unique, skipped: skipped + sources.length - unique.length }
}
