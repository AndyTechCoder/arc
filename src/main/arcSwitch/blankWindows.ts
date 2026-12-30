import { dict, unwrap, windowContext, type Dict, type TabIconReader } from '../../shared/arcFormat'
import { unboxProfile } from '../../shared/arcProfile'
import { activeItem, windowAppearance } from './layout'
import {
  matchedSidebars,
  otherContext,
  sameOwner,
  savedIdentifier,
  windowPage,
  windowSection,
  type WindowPage,
} from './windowSidebars'

type BlankWindow = {
  pages: WindowPage[]
  active: string
  layout: ReturnType<typeof windowAppearance>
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

export function readBlankWindows(sidebar: Dict, saved: Dict, readIcon?: TabIconReader) {
  const windows = new Map<string, BlankWindow[]>()
  let count = 0
  let remaining = 2048
  for (const { id, row, container } of matchedSidebars(sidebar, saved, 'standalone')) {
    if (count >= 20 || !remaining) break
    const style = blankStyle(row, id)
    if (!style) continue
    const section = windowSection(container, row, id)
    if (!section || !sameOwner(section.profile, style)) continue
    const pages: WindowPage[] = []
    for (const child of section.children) {
      const page = windowPage(section, id, child, readIcon)
      if (!page) continue
      pages.push(page)
      if (!--remaining) break
    }
    if (!pages.length) continue
    // Do not infer the selected tab from sidebar order or from another
    // window. A missing focus leaves every recovered tab asleep.
    const active = activeItem(row)
    const group = windows.get(section.profile.name) ?? []
    group.push({ pages, active, layout: windowAppearance(row) })
    windows.set(section.profile.name, group)
    count++
  }
  return windows
}
