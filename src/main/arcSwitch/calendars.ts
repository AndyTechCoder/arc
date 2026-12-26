import { previewSource } from '../../shared/appPreview'
import { dict, pairs, string, unwrap } from '../../shared/arcFormat'
import type { CalendarOptions, LinkLead } from '../../shared/calendar'
import type { ImportItem, ImportSpace } from '../../shared/transfer'
import { itemKey } from './layout'

const labels = new Map<string, LinkLead>([
  ['never', -1],
  ['onStart', 0],
  ['twoMinutesBefore', 2],
  ['fiveMinutesBefore', 5],
  ['tenMinutesBefore', 10],
])

function alertLead(value: unknown) {
  if (typeof value === 'string') return labels.get(value)
  const fields = Object.entries(dict(value))
  if (fields.length !== 1) return
  const [name, content] = fields[0]
  if (content && typeof content === 'object' && !Array.isArray(content) && !Object.keys(content).length)
    return labels.get(name)
  return undefined
}

function keyed<T>(raw: unknown, accept: (v: unknown) => T | undefined) {
  const values = new Map<string, T>()
  const seen = new Set<string>()
  const data = unwrap(raw)
  if (Array.isArray(data) && data.length % 2) return values
  for (const [k, v] of pairs(data).slice(0, 2048)) {
    const key = unwrap(k)
    const row = dict(key)
    const id = itemKey(string(key) || string(unwrap(row.rawValue ?? row.id)))
    if (!id || id.length > 128) continue
    if (seen.has(id)) {
      values.delete(id)
      continue
    }
    seen.add(id)
    const value = accept(unwrap(v))
    if (value !== undefined) values.set(id, value)
  }
  return values
}

export function calendarChoices(extra: Map<string, unknown>, disabled: string[]) {
  const toggle = (v: unknown) => (typeof v === 'boolean' ? v : undefined)
  return {
    hover: keyed(extra.get('liveCalendarPreviewPreferences'), toggle),
    countdown: keyed(extra.get('liveCalendarBadgePreferences'), toggle),
    lead: keyed(extra.get('liveCalendarNotificationPreferences'), alertLead),
    hidden: new Set(disabled),
  }
}

type SourceTab = Extract<ImportItem, { type: 'tab' }>
type Settings = Map<SourceTab, CalendarOptions>

// Match only current, single-page calendar pins. A repeated live item ID
// cannot transfer a preference between profiles. The host list applies
// to Favorites only. It never grants access to a service.
export function calendarPins(
  groups: Map<string, ImportSpace[]>,
  rules: ReturnType<typeof calendarChoices>,
) {
  const byProfile = new Map<string, Settings>()
  const { hover, countdown, lead, hidden } = rules
  if (!hover.size && !countdown.size && !lead.size && !hidden.size) return byProfile
  const owners = new Map<string, SourceTab | null>()
  const pins: { profile: string; tab: SourceTab; ids: string[]; hide: boolean }[] = []
  function collect(profile: string, rows: ImportItem[], favorite: boolean) {
    for (const tab of rows) {
      if (tab.type === 'group') {
        collect(profile, tab.children, false)
        continue
      }
      if (tab.pages.length !== 1 || tab.sourceIds?.length !== 1) continue
      const app = previewSource(tab.pages[0].url)
      if (app?.kind !== 'calendar') continue
      const ids = [
        ...new Set([tab.liveItemId, tab.sourceIds[0]].map((v) => itemKey(v ?? '')).filter(Boolean)),
      ]
      for (const id of ids) owners.set(id, owners.has(id) ? null : tab)
      pins.push({ profile, tab, ids, hide: favorite && hidden.has(new URL(app.root).hostname) })
    }
  }
  for (const [profile, spaces] of groups) {
    collect(profile, spaces[0]?.favorites ?? [], true)
    for (const space of spaces) collect(profile, space.pinned, false)
  }
  for (const { profile, tab, ids, hide } of pins) {
    const keys = ids.filter((k) => owners.get(k) === tab)
    const get = <T>(options: Map<string, T>) => {
      for (const key of keys) if (options.has(key)) return options.get(key)
      return undefined
    }
    const values: CalendarOptions = {}
    const preview = get(hover),
      time = get(countdown),
      link = get(lead)
    if (preview !== undefined) values.hover = preview
    if (time !== undefined || hide) values.countdown = time ?? false
    if (link !== undefined) values.lead = link
    if (!Object.keys(values).length) continue
    let selected = byProfile.get(profile)
    if (!selected) byProfile.set(profile, (selected = new Map()))
    selected.set(tab, values)
  }
  return byProfile
}
