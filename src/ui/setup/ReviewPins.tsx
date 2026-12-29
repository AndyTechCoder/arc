import { ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pinReviewSize, type PinVisitReview, type SwitchProfile } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { request } from '../store'

export function ReviewPins({
  ticket,
  profile,
  checked,
  select,
  reveal,
}: {
  ticket: string
  profile: SwitchProfile
  checked: string[]
  select: (id: string) => void
  reveal: (list: HTMLDetailsElement, paging: boolean) => void
}) {
  const element = useRef<HTMLDetailsElement>(null)
  const [offset, show] = useState<number>()
  const [rows, fill] = useState<PinVisitReview[]>()
  const paging = useRef(false)
  const total = profile.pinVisits ?? 0
  useEffect(() => {
    if (offset === undefined) return
    let cancelled = false
    void request('switchArc', { op: 'pinVisits', ticket, profileId: profile.id, offset }).then(
      (reply) => {
        if (!cancelled) fill(reply.stage === 'pinVisits' ? reply.visits : [])
      },
      () => {
        if (!cancelled) fill([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [ticket, profile.id, offset])
  useLayoutEffect(() => {
    const list = element.current
    if (!rows || !list?.open) return
    if (paging.current && document.activeElement === list.querySelector('summary'))
      list.querySelector<HTMLButtonElement>('[role="checkbox"]')?.focus({ preventScroll: true })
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
      className="switch-notes switch-resume"
      name="pin-visits"
      ref={element}
      onToggle={(e) => page(e.currentTarget.open ? 0 : undefined)}
    >
      <summary>
        <ChevronRight size={13} />
        <span>
          Review pages visited from pins · <bdi>{profile.name}</bdi>
        </span>
        <b>
          {checked.length.toLocaleString()} of {total.toLocaleString()}
        </b>
      </summary>
      {offset !== undefined && (
        <section>
          <span>
            Choose where to resume. Each pin keeps its saved address for Reset. Only select pages you
            recognize.
          </span>
          {!rows ? (
            <div role="status">Reading visits…</div>
          ) : !rows.length ? (
            <div role="status">Couldn’t load these visits. Close this list and try again.</div>
          ) : (
            <>
              {rows.map((row) => (
                <CheckBox
                  key={row.id}
                  checked={checked.includes(row.id)}
                  onChange={() => select(row.id)}
                  label={
                    <span>
                      <strong>
                        <bdi>{row.name}</bdi>
                      </strong>
                      <small>
                        <bdi>{row.location}</bdi>
                      </small>
                      <small>
                        Saved <bdi dir="ltr">{row.saved}</bdi>
                      </small>
                      <small>
                        Resume at <bdi dir="ltr">{row.current}</bdi>
                      </small>
                      <small>
                        {new Date(row.time).toLocaleDateString(undefined, { dateStyle: 'medium' })} ·
                        Back {row.back} · Forward {row.forward}
                      </small>
                    </span>
                  }
                />
              ))}
              {(offset > 0 || offset + rows.length < total) && (
                <nav aria-label="Pages visited from pins">
                  <button disabled={!offset} onClick={() => page(Math.max(0, offset - pinReviewSize))}>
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
