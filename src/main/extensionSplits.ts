import type { Session, WebContents } from 'electron'
import type { TabChange } from '../shared/bridge'
import { planSplit } from '../shared/extensionSplits'
import { addExtensionMethod } from './extensionHost'
import { extensionRows } from './extensionTabs'
import type { WindowContext } from './windows'

type Row = ReturnType<typeof extensionRows>[number]
function participant({ guest, pageId }: Row) {
  return { pageId, guestId: guest.id }
}

export function bindSplits(
  ses: Session,
  candidates: () => WindowContext[],
  change: (guest: WebContents, details: TabChange) => Promise<void>,
  enqueue: <T>(fn: () => Promise<T>) => Promise<T>,
) {
  function all() {
    return candidates().flatMap((c) => extensionRows(ses, c))
  }
  addExtensionMethod(ses, 'tabs.createSplit', (_, ids) =>
    enqueue(async () => {
      if (
        !Array.isArray(ids) ||
        ids.length !== 2 ||
        ids[0] === ids[1] ||
        !ids.every((id) => Number.isSafeInteger(id) && id >= 0)
      )
        throw Error('Choose exactly two different tabs.')
      // Preserve strip order even if the caller supplied right, left.
      const rows = all().filter((row) => ids.includes(row.guest.id))
      const [a, b] = rows
      if (
        !a ||
        !b ||
        a.context !== b.context ||
        b.index !== a.index + 1 ||
        a.pinned !== b.pinned ||
        a.groupId !== b.groupId ||
        a.split ||
        b.split
      )
        throw Error('Choose two adjacent, independent tabs in the same window and group.')
      const split = planSplit(a.context.store.data, a.profileId, 'join', rows.map(participant))
      if (!split) throw Error('These sidebar rows cannot share a Split View.')
      await change(a.guest, { split })
      const id = rows[0].split?.id
      if (id === undefined || rows[1].split?.id !== id || rows.some((row) => row.guest.isDestroyed()))
        throw Error('The tabs changed before they could be split.')
      return id
    }),
  )
  addExtensionMethod(ses, 'tabs.unsplit', (_, id) =>
    enqueue(async () => {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0)
        throw Error('Invalid split view ID.')
      const rows = all().filter((row) => row.split?.id === id)
      const first = rows[0]
      if (!first) throw Error('Split View is no longer available.')
      const split = planSplit(
        first.context.store.data,
        first.profileId,
        'separate',
        rows.map(participant),
      )
      if (!split) throw Error('These sidebar rows cannot be separated.')
      await change(first.guest, { split })
      if (rows.some((row) => row.guest.isDestroyed() || row.split))
        throw Error('The tabs changed before they could be separated.')
    }),
  )
}
