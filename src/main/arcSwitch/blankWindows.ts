import type { ImportItem } from '../../shared/transfer'
import { MAX_PANES } from '../../shared/workspace'
import { label } from './files'
import {
  dict,
  iconFor,
  list,
  sidebarItemId,
  splitLayout,
  unwrap,
  windowContext,
  type Dict,
  type TabIconReader,
} from '../../shared/arcFormat'
import { unboxProfile } from '../../shared/arcProfile'
import { windowData, type ArcWindow } from './layout'
import {
  matchedSidebars,
  otherContext,
  sameOwner,
  savedIdentifier,
  windowPage,
  windowSection,
  type WindowPage,
} from './windowSidebars'

type BlankTab = Omit<Extract<ImportItem, { type: 'tab' }>, 'pages' | 'sourceIds'> & {
  pages: WindowPage[]
  sourceIds: string[]
}

type BlankWindow = {
  tabs: (BlankTab & { lastActive: number })[]
  active: string
  layout: ArcWindow['layout']
  foldedGroups: Set<string>
}

// Arc encodes standalone either as an enum tag or with a window identifier.
// Require the exact case. A standard window alone can also be private.
function standalone(value: unknown, id: string) {
  const raw = unboxProfile(value)
  if (raw === 'standalone') return true
  const tag = dict(raw)
  if (Object.keys(tag).length !== 1 || !Object.hasOwn(tag, 'standalone')) return false
  const payload = unboxProfile(tag.standalone)
  if (payload === true || (payload === dict(payload) && !Object.keys(dict(payload)).length)) return true
  return savedIdentifier(payload) === id
}

function blankStyle(row: Dict, id: string) {
  const style = dict(unboxProfile(row.style))
  if (Object.keys(style).length !== 1 || !Object.hasOwn(style, 'standard')) return
  const standard = dict(unboxProfile(style.standard))
  const { sidebarContext, ...rest } = standard
  if (!standalone(sidebarContext, id) || otherContext(rest)) return
  const session = dict(unwrap(standard.session))
  const source = unwrap(session.entryPoint)
  if (
    row.modalState != null ||
    standard.modalState != null ||
    otherContext(session) ||
    source === 'browserPopup' ||
    Object.hasOwn(dict(source), 'browserPopup') ||
    windowContext(source)
  )
    return
  return standard
}

type Section = NonNullable<ReturnType<typeof windowSection>>

// Check every claim before following a Split View. A pane that also
// occurs under a different parent has ambiguous ownership.
function uniqueParents(section: Section) {
  const seen = new Set<string>()
  for (const [parent, item] of section.items) {
    for (const raw of list(item.childrenIds)) {
      const id = savedIdentifier(raw)
      const owner = section.items.get(id)?.parentID
      if (!id || seen.has(id) || (owner != null && savedIdentifier(owner) !== parent)) return false
      seen.add(id)
    }
  }
  return true
}

function blankTab(
  section: Section,
  window: string,
  id: string,
  active: string,
  readIcon?: TabIconReader,
): BlankTab | undefined {
  const entry = section.items.get(id)
  if (!entry || otherContext(entry) || !sameOwner(section.profile, entry)) return
  const data = dict(entry.data)
  if (Object.keys(data).length !== 1) return
  if (data.tab) {
    const page = windowPage(section, window, id, readIcon)
    if (!page) return
    return {
      type: 'tab',
      sourceIds: [id],
      pages: [page],
      name: page.name,
      icon: page.icon,
      unread: page.unread,
      referrer: page.referrer,
    }
  }
  if (!data.splitView) return
  const raw = unboxProfile(data.splitView)
  const split = dict(raw)
  if (split !== raw || otherContext(split) || !sameOwner(section.profile, split)) return
  const children = list(entry.childrenIds).map(sidebarItemId)
  if (children.length < 2 || children.length > MAX_PANES) return
  const panes = { ...section, sectionId: id }
  const pages: WindowPage[] = []
  for (const key of children) {
    const page = windowPage(panes, window, savedIdentifier(key), readIcon)
    if (!page) return
    if (page.name || page.icon) page.pane = { name: page.name, icon: page.icon }
    pages.push(page)
  }
  const layout = splitLayout(split, children)
  const focused = pages.findIndex((p) => p.item === active)
  return {
    type: 'tab',
    sourceIds: [id, ...pages.map((p) => p.item)],
    pages,
    unread: entry.isUnread === true || undefined,
    name: label(entry.title) || undefined,
    icon: iconFor(entry) || iconFor(split) || undefined,
    ...layout,
    focused: focused < 0 ? layout.focused : focused,
  }
}

// A Today group owns only direct tabs or splits. Never descend through
// an unknown, private or differently owned wrapper to salvage its children.
function* blankEntries(section: Section, window: string, active: string, readIcon?: TabIconReader) {
  for (const id of section.children) {
    const item = section.items.get(id)
    const data = dict(item?.data)
    if (!Object.hasOwn(data, 'tabGroup')) {
      const tab = blankTab(section, window, id, active, readIcon)
      if (tab) yield tab
      continue
    }
    const raw = unboxProfile(data.tabGroup)
    const group = dict(raw)
    if (
      !item ||
      Object.keys(data).length !== 1 ||
      raw !== group ||
      otherContext(item) ||
      otherContext(group) ||
      !sameOwner(section.profile, item, group)
    )
      continue
    const title = label(group.title, 160)
    const members = { ...section, sectionId: id }
    for (const child of list(item.childrenIds)) {
      const tab = blankTab(members, window, savedIdentifier(child), active, readIcon)
      if (!tab) continue
      if (title) tab.todayGroup = { id, title }
      yield tab
    }
  }
}

export function readBlankWindows(sidebar: Dict, saved: Dict, readIcon?: TabIconReader) {
  const windows = new Map<string, BlankWindow[]>()
  let count = 0
  let remaining = 2048
  for (const { id, row, container } of matchedSidebars(sidebar, saved, 'standalone')) {
    if (count >= 20 || !remaining) break
    const style = blankStyle(row, id)
    if (!style) continue
    const section = windowSection(container, row, id)
    if (!section || !sameOwner(section.profile, style) || !uniqueParents(section)) continue
    // Do not infer the selected tab from sidebar order or from another
    // window. A missing focus leaves every recovered tab asleep.
    const { active, dates, created, expanded, folded, layout } = windowData(row)
    const foldedGroups = new Set<string>()
    const tabs: BlankWindow['tabs'] = []
    for (const tab of blankEntries(section, id, active, readIcon)) {
      if (tab.pages.length > remaining) continue
      const group = tab.todayGroup?.id
      if (group && folded.has(group) && !expanded.has(group)) foldedGroups.add(group)
      const lastActive = Math.max(
        ...tab.pages.map((v) => v.when),
        ...tab.sourceIds.map((key) => Math.max(dates.get(key) ?? 0, created.get(key) ?? 0)),
      )
      tabs.push({ ...tab, lastActive })
      remaining -= tab.pages.length
      if (!remaining) break
    }
    if (!tabs.length) continue
    const group = windows.get(section.profile.name) ?? []
    group.push({ tabs, active, layout, foldedGroups })
    windows.set(section.profile.name, group)
    count++
  }
  return windows
}
