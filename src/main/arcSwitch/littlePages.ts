import { dict, unwrap, windowContext, type Dict, type TabIconReader } from '../../shared/arcFormat'
import { activeItem } from './layout'
import {
  matchedSidebars,
  otherContext,
  windowSection,
  windowPage,
  windowProfile,
  type WindowPage,
} from './windowSidebars'

function readPage(container: Dict, row: Dict, window: string, readIcon?: TabIconReader) {
  const style = dict(unwrap(row.style))
  const state = dict(unwrap(style.little))
  const session = dict(unwrap(state.session))
  const source = unwrap(session.entryPoint)
  if (
    Object.keys(style).length !== 1 ||
    !style.little ||
    state.modalState != null ||
    source === 'browserPopup' ||
    Object.hasOwn(dict(source), 'browserPopup') ||
    windowContext(source) ||
    otherContext(state) ||
    otherContext(session) ||
    otherContext(dict(style.little))
  )
    return
  const section = windowSection(container, row, window)
  if (!section) return
  const { profile, children } = section
  const owner = windowProfile(state.profile)
  if (!owner || profile.name !== owner.name || profile.machine !== owner.machine) return
  const content = row.contents ?? row.windowContentsState ?? row.windowContents
  const active = activeItem(row) || (content == null && children.length === 1 ? children[0] : '')
  if (!active || !children.includes(active)) return
  const page = windowPage(section, window, active, readIcon, session.startTime)
  if (!page) return
  return { directory: profile.name, page }
}

export function readLittlePages(sidebar: Dict, saved: Dict, readIcon?: TabIconReader) {
  const pages = new Map<string, WindowPage[]>()
  for (const { id, row, container } of matchedSidebars(sidebar, saved, 'littleBrowser')) {
    const result = readPage(container, row, id, readIcon)
    if (!result) continue
    const group = pages.get(result.directory) ?? []
    group.push(result.page)
    pages.set(result.directory, group)
  }
  return pages
}
