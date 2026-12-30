import { ChevronRight } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export type RevealReview = (list: HTMLDetailsElement, paging: boolean) => void

// Only one disclosure reads from the active Switch preview at a time.
// Release rows when closed or when replaced by a new preview.
export function PagedReview<T>({
  reveal,
  total,
  size,
  load,
  summary,
  children,
  className,
  label,
  hint,
  noun,
}: {
  reveal: RevealReview
  total: number
  size: number
  load: (offset: number) => Promise<T[]>
  summary: ReactNode
  children: (rows: T[], offset: number) => ReactNode
  className: string
  label: string
  hint?: ReactNode
  noun: 'visits' | 'items'
}) {
  const element = useRef<HTMLDetailsElement>(null)
  const [offset, show] = useState<number>()
  const [rows, fill] = useState<T[]>()
  const paging = useRef(false)
  const readPage = useEffectEvent(load)
  useEffect(() => {
    if (offset === undefined) return
    let cancelled = false
    void readPage(offset).then(
      (items) => {
        if (!cancelled) fill(items)
      },
      () => {
        if (!cancelled) fill([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [offset])
  useLayoutEffect(() => {
    const list = element.current
    if (!rows || !list?.open) return
    if (paging.current && document.activeElement === list.querySelector('summary'))
      list.querySelector<HTMLElement>('[role="checkbox"], ol')?.focus({ preventScroll: true })
    reveal(list, paging.current)
    paging.current = false
  }, [rows, reveal])
  function page(start?: number) {
    // The page buttons disappear during the read. Keep focus inside
    // the disclosure unless the user moves it elsewhere while waiting.
    paging.current = start !== undefined && offset !== undefined
    if (paging.current) element.current?.querySelector('summary')?.focus({ preventScroll: true })
    fill(undefined)
    show(start)
  }
  return (
    <details
      className={'switch-notes switch-paged ' + className}
      name="switch-review"
      ref={element}
      onToggle={(e) => page(e.currentTarget.open ? 0 : undefined)}
    >
      <summary aria-label={noun === 'items' ? label : undefined}>
        <ChevronRight size={13} />
        {summary}
      </summary>
      {offset !== undefined && (
        <section>
          {hint && <span>{hint}</span>}
          {!rows ? (
            <div role="status">Reading {noun}…</div>
          ) : !rows.length ? (
            <div role="status">Couldn’t load these {noun}. Close this list and try again.</div>
          ) : (
            <>
              {children(rows, offset)}
              {(offset > 0 || offset + rows.length < total) && (
                <nav aria-label={label}>
                  <button disabled={!offset} onClick={() => page(Math.max(0, offset - size))}>
                    Previous
                  </button>
                  <span>
                    {offset + 1}–{offset + rows.length} of {total}
                  </span>
                  <button
                    disabled={offset + rows.length >= total}
                    onClick={() => page(offset + rows.length)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </section>
      )}
    </details>
  )
}
