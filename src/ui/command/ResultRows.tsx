import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import type { Result } from '../../shared/ranking'

// An imported collection can have thousands of folder destinations. Keep
// the highlighted option mounted for aria-activedescendant even when the
// pointer has scrolled to a different part of the list.
export function ResultRows({
  list,
  results,
  selected,
  children,
}: {
  list: RefObject<HTMLDivElement | null>
  results: Result[]
  selected: number
  children: (result: Result, index: number) => ReactNode
}) {
  const size = results.length
  const large = size > 128 && results.some((r) => r.kind === 'folder')
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => {
    const el = list.current
    if (!large || !el) return
    const read = () => setOffset(Math.floor(el.scrollTop / 400) * 8)
    read()
    el.addEventListener('scroll', read)
    return () => el.removeEventListener('scroll', read)
  }, [large, list, size])
  if (!large) return results.map(children)
  const rows: ReactNode[] = []
  const start = Math.max(0, Math.min(offset, size - 8) - 8)
  const end = Math.min(size, start + 32)
  function gap(from: number, to: number) {
    if (to > from)
      rows.push(
        <div aria-hidden key={'gap-' + from} style={{ flex: 'none', height: (to - from) * 50 - 4 }} />,
      )
  }
  function skip(from: number, to: number) {
    if (selected >= from && selected < to) {
      gap(from, selected)
      rows.push(children(results[selected], selected))
      gap(selected + 1, to)
    } else gap(from, to)
  }
  skip(0, start)
  for (let i = start; i < end; i++) rows.push(children(results[i], i))
  skip(end, size)
  return rows
}
