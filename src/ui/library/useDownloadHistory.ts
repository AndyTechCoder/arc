import { useMemo, useEffect, useState, useRef } from 'react'
import { imageDownload, downloadMatches, type DownloadCursor } from '../../shared/downloads'
import type { Download } from '../../shared/types'
import { notifyError, request, useUI } from '../store'
import { useMediaPreview } from './MediaPreview'

// The shelf only holds recent downloads. Keep older records in this
// Library view and ask SQLite for more when the scroll edge approaches.
export function useDownloadHistory(query: string, profile?: string) {
  const shelf = useUI((s) => s.downloads)
  const [older, append] = useState<Download[]>([])
  // A far-away picture can be ready before the pages between it and
  // the shelf. Keep its actual row mounted until the gap is filled.
  const [ahead, reveal] = useState<Download[]>([])
  // Keep the cursor even after Hide from Arc removes the last recent
  // row. Its timestamp and ID still describe the page boundary in SQLite.
  const [before, advance] = useState<DownloadCursor | null | undefined>(() => shelf.at(-1))
  const end = before === null
  const edge = useRef<HTMLDivElement>(null)
  const [failed, fail] = useState(false)
  const removed = useRef(new Set<string>())
  const items = useMemo(() => {
    const recent = shelf.filter(
      (item) => (!profile || profile === item.profileId) && downloadMatches(item, query),
    )
    const seen = new Set(recent.map((d) => d.id))
    return [...recent, ...older.filter((d) => !seen.has(d.id) && downloadMatches(d, query)), ...ahead]
  }, [shelf, profile, query, older, ahead])
  const images = useMemo(() => items.filter(imageDownload), [items])
  const [nextImage, found] = useState<{ from: string; item: Download }>()
  const { selected, select, preview, origin, last } = useMediaPreview(
    images,
    (item) => void request('downloadMenu', item.id).catch(notifyError),
    ({ id, profileId }, op) => {
      if (op === 'drag') void request('download', { id, op }).catch(notifyError)
      else void request('previewDownload', { id, profileId, open: true }).catch(notifyError)
    },
    nextImage && {
      from: nextImage.from,
      load() {
        const { item } = nextImage
        reveal((rows) =>
          rows.some((row) => row.id === item.id)
            ? rows
            : [...rows, item].sort((a, b) => b.started - a.started || (a.id < b.id ? 1 : -1)),
        )
        return item.id
      },
    },
  )
  useEffect(
    () =>
      window.arc.on('downloadLinks', (updates) => {
        const byId = new Map(updates.map((item) => [item.id, item]))
        append((rows) => rows.map((row) => byId.get(row.id) ?? row))
        reveal((rows) =>
          rows
            .map((row) => byId.get(row.id) ?? row)
            .filter((row) => imageDownload(row) && downloadMatches(row, query)),
        )
        found(undefined)
      }),
    [],
  )
  useEffect(
    () =>
      window.arc.on('removeDownload', (ids) => {
        for (const id of Array.isArray(ids) ? ids : [ids]) removed.current.add(id)
        append((rows) => rows.filter((d) => !removed.current.has(d.id)))
        reveal((rows) => rows.filter((d) => !removed.current.has(d.id)))
        found(undefined)
      }),
    [],
  )
  // Only inspect metadata for the next image in this Profile. Never
  // open a file or append intervening pages just to enable the button.
  useEffect(() => {
    if (!last || !before || failed) {
      found(undefined)
      return
    }
    let disposed = false
    async function check(cursor: DownloadCursor, current: Download) {
      for (;;) {
        const page = await request('downloadPage', {
          profiles: [current.profileId],
          query,
          firstImage: true,
          before: { id: cursor.id, started: cursor.started },
        })
        if (disposed) return
        const hit = page.items[0]
        if (hit && !removed.current.has(hit.id)) return found({ from: current.id, item: hit })
        if (!page.next) return found(undefined)
        cursor = page.next
      }
    }
    void check(ahead.includes(last) ? last : before, last).catch(() => {
      if (!disposed) found(undefined)
    })
    return () => {
      disposed = true
    }
  }, [before, query, last, failed, older, ahead])

  const empty = !items.length
  const target = ahead[0]?.id
  useEffect(() => {
    const holder = edge.current
    if (!holder || end || failed) return
    let disposed = false
    async function load() {
      let cursor = before
      const rows: Download[] = []
      do {
        const { items: batch, next } = await request('downloadPage', {
          profiles: profile ? [profile] : [],
          query,
          before: cursor ? { id: cursor.id, started: cursor.started } : undefined,
        })
        if (disposed) return
        rows.push(...batch)
        cursor = next
        if (!target || batch.some((d) => d.id === target)) break
      } while (cursor)
      advance(cursor ?? null)
      append((list) => list.concat(rows.filter((d) => !removed.current.has(d.id))))
      if (target) {
        const arrived = new Set(rows.map((item) => item.id))
        reveal((list) => (cursor ? list.filter((item) => !arrived.has(item.id)) : []))
      }
    }
    const start = () =>
      void load().catch(() => {
        if (!disposed) fail(true)
      })
    const observer = new IntersectionObserver(
      (events) => {
        // Chromium can deliver both sides of a crossing together.
        if (!events.at(-1)?.isIntersecting || disposed) return
        observer.disconnect()
        start()
      },
      { root: holder.closest('.library-scroll'), rootMargin: '500px' },
    )
    if (target) start()
    else observer.observe(holder)
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [before, query, profile, end, failed, empty, target, older])
  return { items, end, failed, edge, retry: () => fail(false), selected, select, origin, preview }
}
