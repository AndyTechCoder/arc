import {
  createContext,
  useContext,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'

// Chromium's settings dialogs are modal inside one page. Placing these
// on the shell document's top layer would also block the sidebar, Peek
// controls and every other pane in a split.
export const SettingsSurface = createContext<RefObject<HTMLDivElement | null> | null>(null)
function buttons(panel: HTMLElement) {
  return [...panel.querySelectorAll<HTMLElement>('button, input, select, [tabindex]')].filter(
    (node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0,
  )
}
type Props = {
  title: string
  className: string
  close: () => void
  children: ReactNode
}
export function SettingsDialog({ title, className, children, close }: Props) {
  const surface = useContext(SettingsSurface)
  // A direct link can open a dialog on the very first render, before
  // its Settings page ref is populated.
  const [host, mount] = useState(surface?.current)
  useEffect(() => {
    mount(surface?.current)
  }, [surface])
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const current = panel.current
    if (!host || !current) return
    const focus = document.activeElement
    const behind = [...host.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && !el.inert && !el.contains(current),
    )
    for (const el of behind) el.inert = true
    ;(
      current.querySelector<HTMLElement>('[data-initial-focus]') ??
      buttons(current)[0] ??
      current
    ).focus({ preventScroll: true })
    return () => {
      for (const el of behind) el.inert = false
      if (
        current.contains(document.activeElement) &&
        focus instanceof HTMLElement &&
        host.contains(focus)
      )
        focus.focus({ preventScroll: true })
    }
  }, [host])
  if (!host) return null
  return createPortal(
    <div className="ws-shade">
      <div
        role="dialog"
        aria-label={title}
        className={className}
        tabIndex={-1}
        ref={panel}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing || e.defaultPrevented) return
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
          if (e.key !== 'Tab') return
          const items = buttons(e.currentTarget)
          const first = items.at(0)
          const last = items.at(-1)
          if (e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
            e.preventDefault()
            ;(e.shiftKey ? last : first)?.focus()
          }
        }}
      >
        {children}
      </div>
    </div>,
    host,
  )
}
