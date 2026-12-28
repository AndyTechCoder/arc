import { useEffect, useEffectEvent, useLayoutEffect, useReducer, useState } from 'react'
import {
  articlePageSize,
  type ReadingSnapshot,
  type ArticleRow,
  type ReadingOperation,
} from '../../shared/readingList'
import { current, get, notifyError, request } from '../store'

type Snapshot = ReadingSnapshot & { url?: string }
type PageAddress = { read: boolean; offset: number }

export function useReadingList(
  profileId: string,
  url: string | undefined,
  beforeChange: (next: ReadingSnapshot) => void,
) {
  const [snapshot, replace] = useState<Snapshot>()
  const [error, warn] = useState(false)
  const [attempt, refresh] = useReducer((v) => v + 1, 0)

  const receive = useEffectEvent((next: ReadingSnapshot) => {
    if (snapshot && next.revision !== snapshot.revision) beforeChange(next)
    replace({ ...next, url })
  })

  useLayoutEffect(() => {
    let active = true
    let ticket = 0
    const load = async (markSeen: boolean) => {
      const generation = ++ticket
      try {
        const reply = await request('readingList', {
          profileId,
          op: { kind: 'page', offset: 0, hasBeenRead: false, current: url, markSeen },
        })
        if (!active || ticket !== generation || typeof reply === 'string') return
        warn(false)
        receive(reply)
      } catch {
        if (active && ticket === generation) warn(true)
      }
    }
    const off = window.arc.on('readingListChanged', (change) => {
      if (change.profileId === profileId) void load(true)
    })
    void load(true)
    return () => {
      active = false
      off()
    }
  }, [profileId, url, attempt])

  async function edit(op: Exclude<ReadingOperation, { kind: 'page' }>) {
    try {
      const reply = await request('readingList', { profileId, op })
      if (reply === 'changed') refresh()
    } catch (error) {
      if (get().readingProfile === profileId && current().profile.id === profileId) notifyError(error)
    }
  }
  return { snapshot, error, refresh, edit }
}

// Pages outside the viewport unmount, including their icon data. A late
// reply from another position or an older revision cannot fill a new row.
export function useArticlePage(
  profileId: string,
  snapshot: Snapshot,
  { read, offset }: PageAddress,
  refresh: () => void,
) {
  const [rows, set] = useState<ArticleRow[]>()
  const [failed, fail] = useState(false)
  const provided = !read && offset === 0
  useEffect(() => {
    if (provided || failed) return
    let active = true
    request('readingList', { profileId, op: { kind: 'page', offset, hasBeenRead: read } })
      .then((reply) => {
        if (!active || typeof reply === 'string') return
        if (reply.revision !== snapshot.revision) return refresh()
        set(reply.entries)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [profileId, provided, failed, read, offset, snapshot.revision, refresh])
  return { rows: provided ? snapshot.entries : rows, failed, retry: () => fail(false) }
}

export const rowHeight = 48
export const headingStep = 48
export const firstTop = 52

export function visiblePages(top: number, count: number, viewport: { y: number; height: number }) {
  const start = Math.max(0, Math.floor((viewport.y - top) / rowHeight) - 6)
  const end = Math.min(count, Math.ceil((viewport.y + viewport.height - top) / rowHeight) + 6)
  const pages: { offset: number; from: number; to: number }[] = []
  for (
    let offset = Math.floor(start / articlePageSize) * articlePageSize;
    offset < end;
    offset += articlePageSize
  )
    pages.push({
      offset,
      from: Math.max(offset, start) - offset,
      to: Math.min(end - offset, articlePageSize),
    })
  return pages
}

export function articleAge(now: number, stamp: number) {
  const seconds = (now - stamp) / 1000
  if (seconds < 0) return ''
  const [step, unit] =
    seconds < 59.5
      ? ([1, 'sec'] as const)
      : seconds < 3570
        ? ([60, 'min'] as const)
        : seconds < 84600
          ? ([3600, 'hr'] as const)
          : seconds < 86400 * 365
            ? ([86400, 'day'] as const)
            : ([86400 * 365, 'yr'] as const)
  const n = Math.round(seconds / step)
  return n + ' ' + unit + (n === 1 ? '' : 's') + ' ago'
}
