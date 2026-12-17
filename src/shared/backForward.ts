import type { PageHistory } from './bridge'
import type { Bookmark } from './types'

// Arc 1.172.2's long press opens the panel at about 0.8 seconds. The
// maximum observed list is shorter than Chromium's twelve-item menu.
export const holdHistory = 780
export const menuHistoryLimit = 12
export type NavigationRow = Bookmark & { index: number | 'opener' }

export function historyRows(stack: PageHistory, forward: boolean, opener?: Bookmark) {
  const rows: NavigationRow[] = []
  const direction = forward ? 1 : -1
  for (let i = 1; i <= menuHistoryLimit; i++) {
    const index = stack.index + i * direction
    const entry = stack.entries[index]
    if (!entry) break
    rows.push({ ...entry, index })
  }
  if (!rows.length && !forward && opener) rows.push({ ...opener, index: 'opener' })
  return rows
}

export function historyPosition(
  button: { x: number; y: number; width: number; height: number },
  rows: number,
  width: number,
  height: number,
) {
  const middle = button.x + button.width / 2
  const left = Math.max(6, Math.min(middle - 110, width - 226))
  // 6 pt triangle, then an 8 pt inset before the nearest 40 pt row.
  const top = button.y + button.height + 16
  const visible = Math.max(40, Math.min(rows * 40, height - top - 22))
  return { left, top, arrow: Math.max(17, Math.min(203, middle - left)), visible }
}
