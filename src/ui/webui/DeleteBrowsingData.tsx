import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { Profile } from '../../shared/types'
import { timePeriod, timePeriods, type TimePeriod } from '../../shared/browsingData'
import { useBrowsingData } from '../browser/useBrowsingData'
import { SettingsDialog } from './SettingsDialog'
import './browsingData.css'

function TimePicker({
  value,
  choose,
  disabled,
}: {
  value: TimePeriod
  choose: (id: TimePeriod) => void
  disabled: boolean
}) {
  const row = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const [expanded, show] = useState(false)
  const [count, fit] = useState(4)
  const [edge, align] = useState<number>()
  const [width, measure] = useState(0)
  // At most four chips are visible alongside More. The selected period
  // always occupies a visible slot, even in a very narrow split.
  const visible = timePeriods.slice(0, count)
  if (!visible.some((p) => p.id === value)) visible[count - 1] = timePeriod(value)!
  const others = timePeriods.filter((p) => !visible.includes(p))
  useLayoutEffect(() => {
    const el = row.current!
    let previous = el.offsetWidth
    const resize = new ResizeObserver(() => {
      if (el.offsetWidth === previous) return
      previous = el.offsetWidth
      measure(previous)
      fit(4)
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = row.current!
    if (count > 1 && el.scrollWidth > el.clientWidth) fit(count - 1)
    if (more.current)
      align(Math.max(0, el.clientWidth - more.current.offsetLeft - more.current.offsetWidth))
  }, [count, value, width])
  useLayoutEffect(() => {
    if (!expanded) return
    const el = row.current!
    el.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus()
    const close = (e: Event) => {
      if (e.target instanceof Node && !el.contains(e.target)) show(false)
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('focusin', close, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('focusin', close, true)
    }
  }, [expanded])
  function select(period: TimePeriod) {
    if (expanded) more.current?.focus()
    show(false)
    fit(4)
    choose(period)
  }
  return (
    <div
      className="ws-period"
      role="group"
      aria-label="Time range"
      ref={row}
      onKeyDown={(e) => {
        if (!expanded) {
          if (e.target === more.current && e.key === 'ArrowDown') {
            e.preventDefault()
            show(true)
          }
          return
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          show(false)
          more.current?.focus()
        }
        if (e.key === 'Tab') show(false)
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        const items = Array.from(row.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]'))
        const i = items.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        items[next]?.focus()
      }}
    >
      {visible.map((t) => (
        <button
          type="button"
          className="ws-chip"
          key={t.id}
          disabled={disabled}
          aria-label={t.label}
          aria-pressed={t.id === value}
          onClick={() => select(t.id)}
        >
          {t.id === value && <Check size={16} aria-hidden />}
          {t.id === 6 ? 'Last 15 min' : t.label}
        </button>
      ))}
      <button
        className="ws-chip"
        type="button"
        ref={more}
        aria-haspopup="menu"
        aria-expanded={expanded}
        disabled={disabled}
        onClick={() => show(!expanded)}
      >
        More
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <path d="M4.67 6.5h6.66L8 9.83Z" fill="currentColor" />
        </svg>
      </button>
      {expanded && (
        <div
          className="ws-period-menu"
          style={{ right: edge }}
          role="menu"
          aria-label="More time ranges"
        >
          {others.map((t) => (
            <button role="menuitem" type="button" tabIndex={-1} key={t.id} onClick={() => select(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function DeleteBrowsingData({ profile, close }: { profile: Profile; close: () => void }) {
  const { range, choose, choices, items, toggle, busy, remove } = useBrowsingData(profile, close)
  const [expanded, show] = useState(false)
  const firstMore = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (expanded) firstMore.current?.focus()
  }, [expanded])
  return (
    <SettingsDialog
      title="Delete browsing data"
      className="ws-delete"
      close={() => {
        if (!busy) close()
      }}
    >
      <h2>Delete browsing data</h2>
      <TimePicker value={range} choose={choose} disabled={busy} />
      <div className="ws-delete-scroll">
        <div className="ws-delete-options">
          {choices.slice(0, expanded ? choices.length : 3).map(([key, label, detail], i) => (
            <label key={key}>
              <input
                ref={i === 3 ? firstMore : undefined}
                type="checkbox"
                aria-label={label}
                disabled={busy}
                checked={items.includes(key)}
                onChange={(e) => toggle(key, e.target.checked)}
              />
              <span>
                {label}
                <span className="ws-detail">{detail}</span>
              </span>
            </label>
          ))}
        </div>
        {!expanded && (
          <button className="ws-show-more" disabled={busy} onClick={() => show(true)}>
            Show more
            <ChevronDown size={20} aria-hidden />
          </button>
        )}
      </div>
      <div className="ws-actions">
        <span className="ws-delete-profile" title={profile.name}>
          {profile.name}
        </span>
        <button className="ws-button" disabled={busy} data-initial-focus onClick={close}>
          Cancel
        </button>
        <button
          className="ws-button main"
          disabled={busy || !items.length}
          onClick={() => void remove()}
        >
          {busy ? 'Deleting…' : 'Delete data'}
        </button>
      </div>
    </SettingsDialog>
  )
}
