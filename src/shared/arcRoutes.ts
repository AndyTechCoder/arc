import { dict, list, string, type Dict } from './arcFormat'
import type { ID, Route, Space, Workspace } from './types'
import { uid } from './workspace'

// StorableLinkRouting.json stores Space UUIDs, not Space names. This is
// provenance only. Never accept one of those values as a local destination.
export function originalSpace(value: unknown) {
  if (typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value))
    return value.toLowerCase()
  return undefined
}

type Destination = 'little' | 'current' | { space: string; inLittleArc?: true }
type RouteEntry = {
  target: Destination
} & ({ match: 'default' } | { match: 'contains' | 'equals'; pattern: string })

export interface RoutePlan {
  source: 'Arc routes'
  entries: RouteEntry[]
  skipped: number
}

function only(value: unknown, key: string) {
  return Object.keys(dict(value)).length === 1 && Object.hasOwn(dict(value), key)
}

function empty(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length
}

function destination(value: unknown): Destination | undefined {
  const kind = only(value, 'space') ? 'space' : only(value, 'littleArc') ? 'littleArc' : undefined
  if (!kind) return
  const payload = dict(value)[kind]
  if (!only(payload, '_0')) return
  const location = dict(dict(payload)._0)
  if (only(location, 'mostRecent') && empty(location.mostRecent))
    return kind === 'littleArc' ? 'little' : 'current'
  // Both cases can point at a Space. For littleArc the inner Space
  // chooses a Profile. A direct Profile payload remains a different case.
  if (!only(location, 'space') || !only(location.space, '_0')) return
  const space = originalSpace(dict(location.space)._0)
  if (space) return kind === 'littleArc' ? { space, inLittleArc: true } : { space }
  return undefined
}

function entry(value: unknown): RouteEntry | undefined {
  const rule = dict(value)
  const components = list(rule.sourceComponents)
  if (components.length !== 1) return
  const type = dict(dict(components[0]).componentType)
  if (!only(type, 'urlMatch')) return
  const matcher = dict(type.urlMatch)
  const style = dict(matcher._0)
  const pattern = string(matcher._1).trim()
  if (!pattern || pattern.length > 2048 || /[\p{Cc}\p{Bidi_Control}]/u.test(pattern)) return
  const match =
    only(style, 'contains') && empty(style.contains)
      ? 'contains'
      : only(style, 'matches') && empty(style.matches)
        ? 'equals'
        : undefined
  const target = destination(rule.destination)
  return target && match ? { match, pattern, target } : undefined
}

export function readArcRoutes(data: Dict): RoutePlan {
  if (data.version !== 1 || !Array.isArray(data.rules))
    throw Error('Choose a version 1 StorableLinkRouting.json file.')
  if (data.rules.length > 1000) throw Error('Choose a file with at most 1,000 routes.')
  const entries: RouteEntry[] = []
  let skipped = 0
  for (const raw of data.rules) {
    const row = entry(raw)
    if (row) entries.push(row)
    else skipped++
  }
  const target = destination(data.defaultDestination)
  if (target) entries.push({ match: 'default', target })
  else skipped++
  return { source: 'Arc routes', entries, skipped }
}

// Only the import and Settings pickers use this string. The stored route
// keeps a normal Space ID for deletion, merging, sync and sidebar recovery.
export function routeChoice(target: ID, inLittleArc?: boolean) {
  return inLittleArc ? 'little:' + target : target
}

export function routeTarget(choice: string): Pick<Route, 'target' | 'inLittleArc'> {
  return choice.startsWith('little:')
    ? { target: choice.slice(7), inLittleArc: true }
    : { target: choice }
}

export function defaultRoute(settings: Workspace['settings']) {
  if (!settings.littleArc) return settings.defaultSpace ?? 'current'
  return settings.defaultLittleSpace ? routeChoice(settings.defaultLittleSpace, true) : 'little'
}

export function setDefaultRoute(settings: Workspace['settings'], choice: string) {
  const { target, inLittleArc } = routeTarget(choice)
  settings.littleArc = !!inLittleArc || target === 'little'
  settings.defaultSpace = settings.littleArc || target === 'current' ? undefined : target
  settings.defaultLittleSpace = inLittleArc ? target : undefined
}

export function suggestRoutes(plan: RoutePlan, spaces: Space[]) {
  const matches = new Map<string, ID>()
  for (const space of spaces) {
    const original = space.arcSpaceId
    if (original) matches.set(original, matches.has(original) ? '' : space.id)
  }
  return plan.entries.map(({ target }) => {
    if (typeof target === 'string') return target
    const id = matches.get(target.space)
    return id ? routeChoice(id, target.inLittleArc) : ''
  })
}

// The first match wins. Keep selected rows in source order, reusing
// identical entries (including the initial Google Meet route), then keep
// all other local rules in their existing relative order.
export function importRoutes(data: Workspace, plan: RoutePlan, choices: string[]) {
  const spaceIds = new Set(data.spaces.map((s) => s.id))
  const key = ({ match, pattern, target, inLittleArc }: Omit<Route, 'id'>) =>
    JSON.stringify([match, pattern, target, !!inLittleArc])
  const saved = new Map(data.settings.routes.map((r) => [key(r), r]))
  const first = new Map<string, Route>()
  let fallback: string | undefined
  for (const [i, item] of plan.entries.entries()) {
    const target = choices[i]
    if (!target) continue
    const destination = routeTarget(target)
    if (target !== 'little' && target !== 'current' && !spaceIds.has(destination.target))
      throw Error('A chosen Space is no longer available. Review the destinations.')
    if (item.match === 'default') {
      fallback = target
      continue
    }
    const route = { match: item.match, pattern: item.pattern, ...destination }
    const id = key(route)
    if (!first.has(id)) first.set(id, saved.get(id) ?? { ...route, id: uid() })
  }
  if (first.size) {
    const rest = data.settings.routes.filter((r) => !first.has(key(r)))
    data.settings.routes = [...first.values(), ...rest]
  }
  if (fallback) setDefaultRoute(data.settings, fallback)
  return first.size + (fallback ? 1 : 0)
}
