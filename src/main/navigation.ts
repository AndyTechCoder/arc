import { webURL } from '../shared/urls'
import type { PageHistory } from '../shared/bridge'

// Never persist Electron.NavigationEntry.pageState. It may include POST data,
// form fields and information the user has not chosen to save to disk.
export interface SavedNavigation extends PageHistory {
  scroll?: { left: number; top: number }
}
const HALF = 24

export function navigationSnapshot(
  stack: SavedNavigation,
  expected: string,
): SavedNavigation | undefined {
  if (
    !Array.isArray(stack?.entries) ||
    !Number.isSafeInteger(stack.index) ||
    stack.index < 0 ||
    stack.index >= stack.entries.length ||
    stack.entries[stack.index]?.url !== expected
  )
    return
  const entries: PageHistory['entries'] = []
  let index = -1
  for (
    let i = Math.max(0, stack.index - HALF);
    i <= Math.min(stack.entries.length - 1, stack.index + HALF);
    i++
  ) {
    const entry = stack.entries[i]
    const url = entry?.url
    if (typeof url !== 'string' || url.length > 8192 || !webURL(url)) {
      if (i === stack.index) return
      continue
    }
    if (i === stack.index) index = entries.length
    entries.push({ url, title: typeof entry.title === 'string' ? entry.title.slice(0, 512) : '' })
  }
  if (index === -1) return
  const result: SavedNavigation = { entries, index }
  const { left = 0, top = 0 } = stack.scroll ?? {}
  if (
    (left || top) &&
    Number.isFinite(left) &&
    Number.isFinite(top) &&
    Math.abs(left) < 1e8 &&
    Math.abs(top) < 1e8
  )
    result.scroll = { left, top }
  return entries.length >= 2 || result.scroll ? result : undefined
}
