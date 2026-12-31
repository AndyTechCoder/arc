import { useEffect, useId, useRef } from 'react'
import { SiteIcon } from './SettingsIcons'

// A controlled setting still has an interactive indicator, including when
// the switch is disabled. Put its tooltip above the card's clipping edge.
export function ExtensionIndicator({ label, name }: { label: string; name: string }) {
  const id = useId()
  const icon = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const leaving = useRef<number | undefined>(undefined)
  const cancel = () => window.clearTimeout(leaving.current)
  function hide() {
    cancel()
    const box = tip.current
    if (!box?.matches(':popover-open')) return
    if (box.dataset.phase === 'shown') box.dataset.phase = 'closing'
    else box.hidePopover()
  }
  function show() {
    cancel()
    const box = tip.current
    if (!box || (box.matches(':popover-open') && box.dataset.phase !== 'closing')) return
    if (!box.matches(':popover-open')) box.showPopover()
    box.dataset.phase = 'opening'
    place()
  }
  function place() {
    const box = tip.current
    if (!box?.matches(':popover-open')) return
    const anchor = icon.current
    const area = anchor?.closest('main')
    if (!anchor || !area) return box.hidePopover()
    const rect = anchor.getBoundingClientRect()
    const bounds = area.getBoundingClientRect()
    if (rect.top >= bounds.bottom || rect.bottom <= bounds.top || !rect.width) return box.hidePopover()
    const x = rect.left + (rect.width - box.offsetWidth) / 2
    const above = rect.top - box.offsetHeight - 14
    box.style.left = Math.max(bounds.left, Math.min(x, bounds.right - box.offsetWidth)) + 'px'
    box.style.top = (above > bounds.top ? above : rect.bottom + 14) + 'px'
  }
  function leave() {
    cancel()
    leaving.current = window.setTimeout(hide, 600)
  }
  useEffect(() => {
    // Keyboard focus scrolls its target into view. The resulting scroll
    // event can arrive just after the tooltip has started fading in.
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    return () => {
      cancel()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
    }
  }, [])
  return (
    <>
      <span
        ref={icon}
        role="img"
        tabIndex={0}
        aria-label={label}
        aria-describedby={id}
        className="ws-extension-indicator"
        onPointerEnter={show}
        onPointerLeave={leave}
        onFocus={show}
        onBlur={hide}
        onClick={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            hide()
          }
        }}
      >
        <SiteIcon name="cr:chrome-extension-filled" />
      </span>
      <span
        id={id}
        role="tooltip"
        ref={tip}
        popover="manual"
        className="ws-extension-tip"
        onPointerEnter={show}
        onPointerLeave={leave}
        onAnimationEnd={(e) => {
          if (e.currentTarget.dataset.phase === 'closing') e.currentTarget.hidePopover()
          else e.currentTarget.dataset.phase = 'shown'
        }}
      >
        This setting is enforced by the &quot;{name}&quot; extension.
      </span>
    </>
  )
}
