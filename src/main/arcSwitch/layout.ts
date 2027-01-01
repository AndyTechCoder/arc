import {
  dict,
  list,
  pairs,
  sidebarItemId,
  string,
  unwrap,
  windowContext,
  type Dict,
} from '../../shared/arcFormat'
import {
  shortcutIndex,
  keypadCode,
  shortcutText,
  keyFor,
  validShortcut,
  normalizeStroke,
  shortcutConflicts,
} from '../../shared/commands'
import type { Preferences } from '../../shared/types'
import { MIN_WIDTH, MAX_WIDTH } from '../../shared/sidebar'
import type { SwitchReport } from '../../shared/arcSwitch'
import { normalBrowserContext } from '../../shared/arcProfile'
import { label } from './files'
import { menuCommand } from './menuCommands'

export function arcMillis(value: unknown, now = Date.now()) {
  const v = unwrap(value)
  const at =
    typeof v === 'number'
      ? Math.round((v + 978307200) * 1000)
      : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)
        ? Date.parse(v)
        : NaN
  return Number.isSafeInteger(at) && at > 0 && at <= now + 86400000 ? Math.min(now, at) : 0
}
function name(v: unknown, depth = 0): string {
  const data = unwrap(v)
  const text = string(data)
  if (text) return /^[a-f0-9-]{36}$/i.test(text) ? text.toLowerCase() : text
  if (depth >= 6) return ''
  const row = dict(data)
  return name(
    row.id ??
      row.rawValue ??
      row.sidebarItemID ??
      row.itemID ??
      row.itemId ??
      row.windowContentID ??
      row.sidebar ??
      row.webContent,
    depth + 1,
  )
}
export const itemKey = (id: string) => name(id)
// In the contents format focusedContentID belongs to a window, not the
// sidebar. Translate through that same window's map. Older snapshots have
// a sidebar reference directly in focusedContentID instead.
export function activeItem(row: Dict) {
  const direct = name(
    row.focusedItemID ?? row.focusedSidebarItemID ?? row.activeItemID ?? row.focusedTabID,
  )
  if (direct) return direct
  const saved = dict(unwrap(row.windowContents))
  const contents = dict(
    unwrap(row.contents ?? row.windowContentsState ?? saved.webContent ?? row.windowContents),
  )
  const state = dict(unwrap(contents.splitViewState ?? row.splitViewState))
  const focus = name(state.focusedContentID ?? contents.focusedContentID ?? row.focusedContentID)
  if (!focus) return ''
  const raw = contents.windowContentSidebarItemMap ?? row.windowContentSidebarItemMap
  if (raw === undefined) return state.focusedContentID === undefined ? focus : ''
  const ids = list(state.windowContentIDs)
  if (ids.length && !ids.some((id) => name(id) === focus)) return ''
  const map = dict(unwrap(raw))
  const entries = map.keysToValues ?? raw
  if (Array.isArray(entries) && entries.length % 2) return ''
  let found: string | undefined
  for (const [key, value] of pairs(entries)) {
    if (name(key) !== focus) continue
    if (found !== undefined) return ''
    found = name(value)
  }
  return found ?? ''
}

// Arc 1.178.2's SidebarMode has two cases, anchored and noChrome.
// Accept the saved string and its Swift wrappers. An ambiguous object
// must not change the destination window's current preference.
function sidebarHidden(value: unknown) {
  const raw = unwrap(value)
  const token = enumCase(raw)
  const mode = token === 'rawValue' ? string(dict(raw).rawValue) : token
  if (mode === 'anchored') return false
  if (['noChrome', 'hidden', 'floating', 'collapsed'].includes(mode)) return true
  return undefined
}

function privateFlags(row: Dict) {
  return (
    (row.isIncognito !== undefined && row.isIncognito !== false) ||
    (row.isPrivate !== undefined && row.isPrivate !== false) ||
    (row.contextType !== undefined && !normalBrowserContext(row.contextType))
  )
}

export function restrictedContext(value: unknown) {
  const tag = dict(value)
  return windowContext(value) || privateFlags(tag) || (tag._0 != null && privateFlags(dict(tag._0)))
}

function regularWindow(row: Dict) {
  const style = dict(unwrap(row.style))
  const standard = dict(unwrap(style.standard))
  if (
    [
      row,
      row.style,
      standard,
      standard.sidebarContext,
      row.sidebarContext,
      row.containerType,
      row.windowContents,
      row.windowContentsState,
      row.contents,
    ].some(restrictedContext)
  )
    return false
  return !!(
    row.focusedSpaceID ||
    row.lastFocusedSpaceID ||
    row.sidebarWidth ||
    row.expandedItems ||
    sidebarHidden(row.sidebarMode) !== undefined
  )
}

export function forEachSavedWindow(source: Dict, add: (value: unknown, key?: unknown) => void) {
  const raw = source.windows
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const row = raw[i]
      if (sidebarItemId(row) && i + 1 < raw.length) add(raw[++i], row)
      else add(row)
    }
  } else for (const [key, row] of pairs(raw)) add(row, key)
}

// A dated sidebar can outlive the windows that created it. Unknown IDs
// are expected there, but a known private window or conflicting records
// can never establish ownership of a regular Space’s Today tabs.
function checkedWindows(source: Dict) {
  const seen = new Set<string>()
  const excluded = new Set<string>()
  const rows: Dict[] = []
  function add(value: unknown, key?: unknown) {
    const row = dict(value)
    const keys = [key, row.id, row.windowID].filter((v) => v !== undefined)
    const ids = new Set(keys.map((v) => itemKey(sidebarItemId(v))))
    // Use the same ownership decision for Today, window layout and
    // session bindings. A repeated ID may have a private second owner.
    const valid = regularWindow(row) && ids.size <= 1 && !ids.has('')
    for (const id of ids) {
      if (seen.has(id) || !valid) excluded.add(id)
      seen.add(id)
    }
    if (valid) rows.push(keys.length ? { ...row, id: name(keys[0]) } : row)
  }
  forEachSavedWindow(source, add)
  return { excluded, regular: rows.filter((row) => !row.id || !excluded.has(name(row.id))) }
}

export function excludedWindows(source: Dict) {
  const { excluded } = checkedWindows(source)
  return (id: string) => excluded.has(itemKey(id))
}

function uniqueEntries<T>(raw: unknown, read: (raw: unknown) => T) {
  const values = new Map<string, T>()
  if (Array.isArray(raw) && raw.length % 2) return values
  const seen = new Set<string>()
  for (const [k, v] of pairs(raw)) {
    const key = name(k)
    if (!key) continue
    if (seen.has(key)) {
      values.delete(key)
      continue
    }
    seen.add(key)
    const value = read(v)
    if (value) values.set(key, value)
  }
  return values
}

export function windowAppearance(row: Dict) {
  const layout: NonNullable<SwitchReport['layout']> = {}
  const width = row.sidebarWidth
  if (typeof width === 'number' && Number.isFinite(width) && width > 0)
    layout.sidebarWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))
  const hidden = sidebarHidden(row.sidebarMode)
  if (hidden !== undefined) layout.sidebarHidden = hidden
  const toolbar = row.toolbarVisible ?? row.isToolbarVisible ?? row.topBarDisplayedPreference
  if (typeof toolbar === 'boolean') layout.toolbar = toolbar
  return layout
}

export function windowData(row: Dict) {
  const expanded = new Set<string>()
  const folded = new Set<string>()
  const dates = uniqueEntries(row.itemLastActiveDates, arcMillis)
  const created = uniqueEntries(row.itemCreatedDates, arcMillis)
  const peeked = new Map<string, string[]>()
  const recent = uniqueEntries(row.lastActiveTabsPerSpace, name)
  const layout = windowAppearance(row)
  const flat = list(row.expandedItems)
  if (flat.every((id) => typeof id === 'string' && id !== 'expanded' && id !== 'collapsed')) {
    for (const id of flat) if (name(id)) expanded.add(name(id))
  }
  for (const [key, value] of pairs(row.expandedItems)) {
    const id = name(key)
    if (!id) continue
    if (Object.hasOwn(dict(value), 'expanded') || value === 'expanded' || value === true)
      expanded.add(id)
    if (Object.hasOwn(dict(value), 'collapsed') || value === 'collapsed' || value === false)
      folded.add(id)
    const visible = list(unwrap(dict(value).peeked))
      .map(itemKeyOf)
      .filter(Boolean)
    if (visible.length) peeked.set(id, visible)
  }
  for (const v of list(row.expandedItemIDs)) if (name(v)) expanded.add(name(v))
  const collapsed = new Set(list(row.spacesWithCollapsedPinnedSections).map(itemKeyOf))
  const focus = name(row.focusedSpaceID) || name(row.lastFocusedSpaceID)
  const active = activeItem(row)
  if (focus && active) recent.set(focus, active)
  return {
    id: name(row.id ?? row.windowID),
    stayOnTop: typeof row.stayOnTop === 'boolean' ? row.stayOnTop : undefined,
    open: new Map<string, { profile: string; when: number }>(),
    layout,
    expanded,
    folded,
    peeked,
    dates,
    created,
    recent,
    collapsed,
    focus,
    active,
  }
}
function itemKeyOf(value: unknown) {
  return name(value)
}
export type ArcWindow = ReturnType<typeof windowData>

export function readLayout(
  source: Dict,
  recovery?: {
    spaces: ReadonlySet<string>
    excluded: (id: string) => boolean
  },
) {
  const focused = name(source.focusedWindowID ?? source.lastFocusedWindowID)
  const savedSpace = name(source.lastFocusedSpaceID)
  const lastSpace = !recovery || recovery.spaces.has(savedSpace) ? savedSpace : ''
  const prefs = dict(unwrap(source.sidebarViewPreferences))
  const checked = checkedWindows(source)
  // Older window numbers can be reused. A dated layout never overrides
  // a known private window and never connects a missing or reassigned Space.
  const regular = !recovery
    ? checked.regular
    : checked.regular.filter((row) => {
        const focus = name(row.focusedSpaceID) || name(row.lastFocusedSpaceID)
        return (!focus || recovery.spaces.has(focus)) && (!row.id || !recovery.excluded(name(row.id)))
      })
  const hadWindows =
    source.windows != null &&
    (Array.isArray(source.windows)
      ? source.windows.length > 0
      : typeof source.windows !== 'object' || Object.keys(source.windows).length > 0)
  if (recovery && hadWindows && !regular.length)
    return { ...windowData({}), count: 0, windows: [] as ArcWindow[] }
  let index = regular.findIndex((v) => focused && name(v.id ?? v.windowID) === focused)
  // Older saves identify only the Space. Keep the saved window order
  // when that alone cannot tell the frontmost window apart.
  if (index < 0 && lastSpace) {
    const matches = regular.filter(
      (v) => (name(v.focusedSpaceID) || name(v.lastFocusedSpaceID)) === lastSpace,
    )
    if (matches.length === 1) index = regular.indexOf(matches[0])
  }
  if (index > 0) regular.unshift(...regular.splice(index, 1))
  if (!regular.length && (lastSpace || Object.keys(windowData(prefs).layout).length)) regular.push({})
  const windows = regular.slice(0, 20).map((row, i) =>
    windowData({
      ...row,
      lastFocusedSpaceID: row.lastFocusedSpaceID ?? (i ? undefined : lastSpace),
      sidebarMode: row.sidebarMode ?? prefs.sidebarMode,
      sidebarWidth: row.sidebarWidth ?? prefs.sidebarWidth,
    }),
  )
  // A dated layout supplies window appearance and matching sidebar IDs
  // only. Never infer activity, running pages or session ownership from it.
  if (recovery)
    for (const frame of windows) {
      frame.dates.clear()
      frame.created.clear()
      if (!frame.focus) frame.active = ''
    }
  return { ...(windows[0] ?? windowData({})), count: regular.length, windows }
}

const keys = new Map(
  Object.entries({
    ' ': 'Space',
    '\r': 'Enter',
    '\t': 'Tab',
    '\x1b': 'Escape',
    '\b': 'Backspace',
    '\x7f': 'Backspace',
    '\uf700': 'Up',
    '\uf701': 'Down',
    '\uf702': 'Left',
    '\uf703': 'Right',
    '\uf728': 'Delete',
    '\uf729': 'Home',
    '\uf72b': 'End',
    '\uf72c': 'PageUp',
    '\uf72d': 'PageDown',
    '+': '=',
  }),
)
function stroke(row: Dict, exit: boolean) {
  const key = string(unwrap(row.keyEquivalent))
  const flags = unwrap(row.deviceIndependentModifierFlags)
  const mask = dict(flags).rawValue ?? flags
  if (
    key.length !== 1 ||
    typeof mask !== 'number' ||
    !Number.isSafeInteger(mask) ||
    mask < 0 ||
    mask > 0xffffff ||
    (mask & 0x40ffff) !== 0
  )
    return
  const fn = key.charCodeAt(0) - 0xf703
  // Cocoa also marks arrows and navigation keys with Fn and/or
  // NumericPad. Only consume those flags for known special characters.
  let symbol: string | undefined
  if (fn > 0 && fn <= 24) symbol = 'F' + fn
  else if (key >= '\uf700' && keys.has(key)) symbol = keys.get(key)
  else if (mask & 0x800000) return
  else if (mask & 0x200000 || key === '\x03')
    symbol = keypadCode(key === '\x03' || key === '\r' ? 'Enter' : key)
  else if (/^[\x20-\x7e]$/.test(key) || keys.has(key)) symbol = keys.get(key) ?? key.toUpperCase()
  if (!symbol) return
  const value = [
    mask & 0x100000 ? 'Mod' : '',
    mask & 0x40000 ? 'Ctrl' : '',
    mask & 0x80000 ? 'Alt' : '',
    mask & 0x20000 ? 'Shift' : '',
    symbol,
  ]
    .filter(Boolean)
    .join('+')
  // Only Arc's Exit action has a plain Escape key. Other actions
  // cannot take over the browser's cancellation key.
  if (exit && value === 'Escape') return value
  return value !== 'Mod+Q' && validShortcut(value) ? value : undefined
}

function actionID(raw: unknown) {
  const rawID = string(raw) || name(dict(raw).identifier ?? raw)
  const id = menuCommand(rawID)
  return shortcutIndex.has(id) && !['littleGlobal', 'globalLittle'].includes(id) ? id : undefined
}
function enumCase(value: unknown) {
  const keys = Object.keys(dict(value))
  return string(value) || (keys.length === 1 ? keys[0] : '')
}

const priorityNames = { web: 'Prefer Websites', both: 'Use Both', browser: 'Prefer Arc' }

// KeyBinding.state is a Swift enum. A .conflict also contains a shortcut,
// and .default contains another. Neither represents an active assignment.
function binding(
  raw: Dict,
  userOverride: boolean,
  exit: boolean,
): { value?: string; preference?: keyof typeof priorityNames } | undefined {
  const row = dict(unwrap(raw.binding ?? raw))
  const state = Object.hasOwn(raw, 'state') ? raw.state : row.state
  const origin = Object.hasOwn(raw, 'source') ? raw.source : row.source
  const source = enumCase(origin)
  if (origin !== undefined && source !== 'userDefined' && source !== 'default') return
  const priority = enumCase(raw.priority ?? row.priority)
  const preference =
    priority === 'overrideWebView' || priority === 'browser'
      ? 'browser'
      : priority === 'low' || priority === 'web'
        ? 'web'
        : priority === 'promptAfterConsumedByWebView' || priority === 'both'
          ? 'both'
          : undefined
  let value: string | undefined
  if (state !== undefined) {
    if (enumCase(state) === 'unset' && (source === 'userDefined' || (!source && userOverride))) {
      const empty = dict(state).unset
      if (
        state === 'unset' ||
        (empty && typeof empty === 'object' && !Array.isArray(empty) && !Object.keys(empty).length)
      )
        return { value: '' }
      return
    }
    if (enumCase(state) !== 'valid') return
    value = stroke(dict(unwrap(dict(state).valid)), exit)
  } else if (
    row.shortcut !== undefined ||
    row.keyEquivalent !== undefined ||
    raw.binding !== undefined
  ) {
    value = stroke(dict(unwrap(row.shortcut ?? row)), exit)
  } else if (preference) return { preference }
  if (!value) return
  return { value, preference }
}

export function readShortcuts(root: Dict) {
  const entries = root.userOverrides ?? root.bindings ?? root.keyBindings
  const result: Preferences['shortcuts'] = {}
  const priorities: Preferences['priorities'] = {}
  const labels: string[] = []
  let skipped = 0
  // Accept both Swift's list of KeyBindings and the older keyed forms.
  const sequence: [unknown, unknown][] =
    Array.isArray(entries) &&
    entries.some(
      (x) =>
        !!dict(x).action ||
        (!!dict(x).identifier && !!(dict(x).state ?? dict(x).binding ?? dict(x).shortcut)),
    )
      ? entries.map((v) => [dict(v).action ?? dict(v).identifier, v])
      : pairs(entries)
  // Multiple records (including different aliases) for one action are
  // ambiguous. Don't let their order choose a shortcut or its priority.
  const unique = new Map<string, Dict | undefined>()
  skipped += Math.max(0, sequence.length - 2000)
  for (const [identifier, input] of sequence.slice(0, 2000)) {
    const id = actionID(identifier)
    if (!id) {
      skipped++
      continue
    }
    if (unique.has(id)) {
      if (unique.get(id)) skipped++
      unique.set(id, undefined)
      skipped++
    } else unique.set(id, dict(unwrap(input)))
  }
  for (const [id, input] of unique) {
    if (!input) continue
    const saved = binding(input, root.userOverrides !== undefined, id === 'escape')
    if (!saved) {
      skipped++
      continue
    }
    const { value, preference } = saved
    if (preference) priorities[id] = preference
    if (value !== undefined && normalizeStroke(value, true) !== normalizeStroke(keyFor(id), true))
      result[id] = value
    if (!preference && !Object.hasOwn(result, id)) continue
    const key = value === '' ? 'Remove shortcut' : value && shortcutText(value, true)
    const details = [key, preference && priorityNames[preference]].filter(Boolean).join(' · ')
    labels.push(label(shortcutIndex.get(id)?.title) + ' — ' + details)
  }
  return { shortcuts: result, priorities, labels, skipped }
}

// Key swaps are valid when both sides migrate. Check the final set, and
// repeat after removing a conflict because restoring defaults can expose
// another collision. Never unbind an existing action silently.
export function applyShortcuts(current: Preferences, incoming: ReturnType<typeof readShortcuts>) {
  const picked = { ...incoming.shortcuts }
  for (const [id, value] of Object.entries(picked)) {
    // An explicit removal can clear a default, never a shortcut set here.
    if (!value && current.shortcuts[id]) delete picked[id]
  }
  let count = 0
  while (true) {
    const conflicts = shortcutConflicts({ ...current.shortcuts, ...picked }, true)
    const remove = Object.keys(picked).filter((id) => conflicts.has(id))
    if (!remove.length) break
    for (const id of remove) delete picked[id]
  }
  for (const [id, value] of Object.entries(picked)) {
    current.shortcuts[id] = value
    count++
  }
  for (const [id, value] of Object.entries(incoming.priorities)) {
    // If the shortcut collided, don't apply its priority to a different key.
    if (Object.hasOwn(incoming.shortcuts, id) && !Object.hasOwn(picked, id)) continue
    current.priorities[id] = value
    if (!Object.hasOwn(picked, id)) count++
  }
  return count
}
