import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HistoryPageResults } from '../../shared/visits'
import { notifyError, request } from '../store'

const empty: HistoryPageResults = { entries: [], total: 0 }
const limit = 125
export function useHistoryData(
  profileId: string,
  text: string,
  site: string | undefined,
  reload: number | undefined,
  enabled: boolean,
) {
  const query = site ? '' : text
  const [result, display] = useState(empty)
  const [loading, load] = useState(true)
  const [revision, refresh] = useState(0)
  const [offset, page] = useState(0)
  const generation = useRef(0)
  const requested = useRef(limit)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!enabled) return
    let debounce = 0
    function changed(id: string) {
      if (id !== profileId) return
      clearTimeout(debounce)
      page(0)
      refresh((value) => value + 1)
    }
    const stop = window.arc.on('historyChanged', changed)
    const off = window.arc.on('visitRecorded', (id) => {
      if (id !== profileId) return
      clearTimeout(debounce)
      debounce = window.setTimeout(() => changed(id), 200)
    })
    return () => {
      clearTimeout(debounce)
      stop()
      off()
    }
  }, [profileId, enabled])

  useLayoutEffect(() => {
    requested.current = limit
    page(0)
    display(empty)
    load(true)
  }, [profileId, query, site, reload, enabled])

  useEffect(() => {
    if (!enabled) return
    const id = ++generation.current
    load(true)
    // Preserve the existing list while another tab visits a page. Refresh
    // as many rows as are already loaded, with bounded messages to the shell.
    async function fetchRows() {
      const target = offset ? offset + limit : requested.current
      const rows: HistoryPageResults = { entries: [], total: 0 }
      let cursor = offset
      while (cursor < target) {
        const data = await request('visits', {
          profileId,
          query,
          site,
          limit: Math.min(500, target - cursor),
          offset: cursor,
        })
        if (id !== generation.current) return
        rows.entries.push(...data.entries)
        rows.total = data.total
        cursor += data.entries.length
        if (!data.entries.length || cursor >= data.total) break
      }
      requested.current = Math.max(limit, Math.ceil(cursor / limit) * limit)
      display((prev) =>
        offset
          ? {
              total: rows.total,
              entries: prev.entries.slice(0, offset).concat(rows.entries),
            }
          : rows,
      )
    }
    const timer = window.setTimeout(
      () => {
        void fetchRows()
          .catch(notifyError)
          .finally(() => {
            if (id === generation.current) load(false)
          })
      },
      query && !offset ? 85 : 0,
    )
    return () => {
      clearTimeout(timer)
      generation.current++
    }
  }, [profileId, query, site, offset, reload, revision, enabled])

  useEffect(() => {
    if (!enabled || !sentinel.current || loading || result.entries.length >= result.total) return
    const observer = new IntersectionObserver(
      ([state]) => {
        if (state.isIntersecting) page(result.entries.length)
      },
      { root: sentinel.current.closest('main'), rootMargin: '220px' },
    )
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [loading, result, enabled])
  return { ...result, loading, sentinel }
}
