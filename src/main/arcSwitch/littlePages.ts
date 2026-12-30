import { dict, type Dict, type TabIconReader } from '../../shared/arcFormat'
import { unboxProfile } from '../../shared/arcProfile'
import { activeItem } from './layout'
import {
  matchedSidebars,
  otherContext,
  temporarySession,
  windowSection,
  windowPage,
  windowProfile,
  type WindowPage,
} from './windowSidebars'

function readPage(container: Dict, row: Dict, window: string, readIcon?: TabIconReader) {
  const style = dict(unboxProfile(row.style))
  const state = dict(unboxProfile(style.little))
  if (Object.keys(style).length !== 1 || !style.little || otherContext(state)) return
  const section = windowSection(container, row, window)
  if (!section) return
  const { profile, children } = section
  const owner = windowProfile(state.profile)
  if (!owner || profile.name !== owner.name || profile.machine !== owner.machine) return
  const session = temporarySession(row, state, profile)
  if (!session) return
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
