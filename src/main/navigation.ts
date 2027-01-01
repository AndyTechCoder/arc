import { webURL } from '../shared/urls'
import type { PageHistory } from '../shared/bridge'

// Never persist Electron.NavigationEntry.pageState. It may include POST data,
// form fields and information the user has not chosen to save to disk.
export interface ScrollOffset {
  left: number
  top: number
}
export interface ImportedNavigation {
  profile: string
  page: string
  url: string
  stack: PageHistory
}
export interface SavedNavigation extends PageHistory {
  scroll?: ScrollOffset
  // Other Back/Forward entries, by index. A URL can appear more than once.
  offsets?: Record<number, ScrollOffset>
}
function offset(value?: ScrollOffset): ScrollOffset | undefined {
  const { left = 0, top = 0 } = value ?? {}
  if (
    (left || top) &&
    Number.isFinite(left) &&
    Number.isFinite(top) &&
    Math.abs(left) < 1e8 &&
    Math.abs(top) < 1e8
  )
    return { left, top }
  return undefined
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
  const offsets: Record<number, ScrollOffset> = {}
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
    else {
      const point = offset(stack.offsets?.[i])
      if (point) offsets[entries.length] = point
    }
    entries.push({ url, title: typeof entry.title === 'string' ? entry.title.slice(0, 512) : '' })
  }
  if (index === -1) return
  const result: SavedNavigation = { entries, index }
  const point = offset(stack.scroll)
  if (point) result.scroll = point
  if (Object.keys(offsets).length) result.offsets = offsets
  return entries.length >= 2 || result.scroll ? result : undefined
}

type Slot = { url: string; point?: ScrollOffset; pending?: boolean }

// Only replay an offset on a restored entry's first load. Once an entry
// has been visited in this process, let Chromium handle its live page state.
export class ReadingPositions {
  private slots: Slot[]
  private index: number
  private initial = true

  constructor(saved?: SavedNavigation) {
    this.index = saved?.index ?? -1
    this.slots =
      saved?.entries.map(({ url }, i) => ({
        url,
        point: i === saved.index ? saved.scroll : saved.offsets?.[i],
        pending: true,
      })) ?? []
  }

  get committedIndex() {
    return this.index
  }

  clearCurrent() {
    const slot = this.slots[this.index]
    if (slot) this.slots[this.index] = { url: slot.url }
  }

  forget(index?: number) {
    if (index === undefined) {
      this.index = -1
      this.slots = []
    } else {
      this.slots.splice(index, 1)
      if (index < this.index) this.index--
    }
  }

  update(entries: PageHistory['entries'], index: number, position?: ScrollOffset, evicted = false) {
    // A live transfer can have more history than our bounded disk copy.
    // On a push at Chromium's entry limit, its first entry drops away.
    const old = this.slots
    let shift = this.initial ? this.index - index : 0
    if (
      !this.initial &&
      index === entries.length - 1 &&
      this.index === index &&
      old.length === entries.length &&
      index > 0 &&
      (evicted ||
        (old[0]?.url !== entries[0]?.url &&
          entries.slice(0, index).every((entry, i) => old[i + 1]?.url === entry.url)))
    )
      shift = 1
    const freshEnd = !this.initial && index === entries.length - 1 && old.length > entries.length
    this.slots = entries.map(({ url }, i) => {
      const previous = old[i + shift]
      return previous?.url === url && !(freshEnd && i === index) ? previous : { url }
    })
    this.index = index
    this.initial = false
    const current = this.slots[index]
    if (position && current) {
      current.point = offset(position)
      current.pending = false
    }
    const offsets: Record<number, ScrollOffset> = {}
    this.slots.forEach(({ point }, i) => {
      if (i !== index && point) offsets[i] = point
    })
    return { scroll: current?.point, offsets }
  }

  resume() {
    const current = this.slots[this.index]
    if (!current?.pending) return
    current.pending = false
    return current.point
  }
}
