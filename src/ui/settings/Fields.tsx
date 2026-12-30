import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, ChevronsUpDown, type LucideIcon } from 'lucide-react'
import type { Preferences } from '../../shared/types'
import { get, patchWorkspace, useUI } from '../store'
import { Modal, Toggle } from '../common/Controls'

type Switch = {
  [K in keyof Preferences]-?: Preferences[K] extends boolean ? K : never
}[keyof Preferences]
export function preference<K extends keyof Preferences>(name: K, value: Preferences[K]) {
  patchWorkspace((d) => {
    d.settings[name] = value
  })
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={'pref-card ' + className}>{children}</div>
}
type Field = { label: string; help?: string; icon?: LucideIcon; color?: string }
export function Row({
  label,
  help,
  icon: Icon,
  color,
  children,
  short = false,
}: { children?: ReactNode; short?: boolean } & Field) {
  return (
    <div className={'pref-field' + (short ? ' short' : '')}>
      {Icon && (
        <span className="pref-tile" style={{ background: color }}>
          <Icon size={14} strokeWidth={2.2} />
        </span>
      )}
      <span className="pref-name">
        {label}
        {help && <small>{help}</small>}
      </span>
      {children}
    </div>
  )
}
export function Option({ name, disabled, ...props }: { name: Switch; disabled?: boolean } & Field) {
  const value = useUI((s) => s.data.settings[name])
  return (
    <Row short {...props}>
      <Toggle
        label={props.label}
        checked={value}
        disabled={disabled}
        onChange={(v) => preference(name, v)}
      />
    </Row>
  )
}
export function Choice({
  label,
  value,
  onChange,
  children,
  compact = false,
}: {
  label: string
  value: string | number
  onChange: (value: string) => void
  children: ReactNode
  compact?: boolean
}) {
  return (
    <label className={'pref-popup' + (compact ? ' compact' : '')}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      {compact ? <ChevronDown size={12} /> : <ChevronsUpDown size={13} strokeWidth={2.3} />}
    </label>
  )
}

// A Settings window can show one sheet, either a form over a shade or
// a modal <dialog> with a native backdrop. Keep both layers and the focus
// trap alive until dismissal finishes. Never delay closing a recovery key.
export function useSheetClose(close: () => void) {
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  return () => {
    // An asynchronous save may finish after the user has left this pane.
    if (!mounted.current) return
    const sheet = document.querySelector<HTMLElement>(
      '.settings-window :is(dialog.dialog-sheet:modal, .shade > .pref-sheet:not(.sync-sheet))',
    )
    if (sheet?.inert) return
    if (
      !sheet ||
      document.hidden ||
      !get().data.settings.animations ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return close()

    // Escape can interrupt the opening. Capture the visible transform
    // and both opacities before replacing any part of that animation.
    const native = sheet instanceof HTMLDialogElement
    const shade = native ? sheet : sheet.parentElement!
    const { transform, opacity } = getComputedStyle(sheet)
    const dim = getComputedStyle(shade, native ? '::backdrop' : null).opacity
    const end = transform === 'none' ? 'translateY(-7px)' : 'translateY(-7px) ' + transform
    // Making the controls inert can move focus to the document body.
    // A second Escape there would otherwise close the whole window.
    const holdKeys = (event: KeyboardEvent) => {
      if (sheet.isConnected && ['Tab', 'Escape', 'Enter'].includes(event.key)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('keydown', holdKeys, true)
    sheet.inert = true
    const timing = { duration: 210, easing: 'ease-in', fill: 'both' } as const
    const card = sheet.animate(
      [
        { transform, opacity },
        { transform: end, opacity: 0 },
      ],
      { ...timing, id: 'pref-dismiss-sheet' },
    )
    const backdrop = shade.animate([{ opacity: dim }, { opacity: 0 }], {
      ...timing,
      id: 'pref-dismiss-dim',
      pseudoElement: native ? '::backdrop' : null,
    })
    void Promise.allSettled([card.finished, backdrop.finished]).then(() => {
      window.removeEventListener('keydown', holdKeys, true)
      if (mounted.current && sheet.isConnected) close()
    })
  }
}

export function Sheet({
  title,
  close,
  children,
  className = '',
  width = 422,
}: {
  title: string
  close: () => void
  children: ReactNode
  className?: string
  width?: number
}) {
  const latest = useRef(close)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // Capture before the sheet's auto-focus fields are mounted.
  const opener = useRef(document.activeElement)
  latest.current = close
  useLayoutEffect(() => {
    const sheet = titleRef.current?.parentElement
    const root = sheet?.closest('.settings-window')
    if (!sheet || !root) return
    const target = opener.current
    const behind: HTMLElement[] = []
    for (let child = sheet.parentElement; child && child !== root; child = child.parentElement) {
      const parent: HTMLElement | null = child.parentElement
      if (!parent) break
      for (const node of parent.children) {
        if (node instanceof HTMLElement && node !== child && !node.inert) {
          node.inert = true
          behind.push(node)
        }
      }
    }
    const items = () =>
      [
        ...sheet.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'),
      ].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length)
    if (!sheet.contains(document.activeElement)) items()[0]?.focus({ preventScroll: true })
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || sheet.inert) return
      if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const choices = items()
        const previous = event.shiftKey
        if (
          !sheet.contains(document.activeElement) ||
          document.activeElement === choices.at(previous ? 0 : -1)
        ) {
          event.preventDefault()
          choices.at(previous ? -1 : 0)?.focus()
        }
        return
      }
      if (event.key !== 'Escape') return
      event.stopPropagation()
      event.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('keydown', keys, true)
      for (const node of behind) node.inert = false
      if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true })
    }
  }, [])
  return (
    <Modal label={title} close={close} className={'pref-sheet ' + className} style={{ width }}>
      <h2 ref={titleRef}>{title}</h2>
      {children}
    </Modal>
  )
}

export function InfoButton({ label, action }: { label: string; action: () => void }) {
  return (
    <button aria-label={label} className="pref-description" onClick={action}>
      <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
        <circle cx="7" cy="7" r="5.95" fill="none" stroke="currentColor" strokeWidth="1.07" />
        <circle cx="6.9" cy="4.1" r=".87" />
        <path
          stroke="currentColor"
          strokeWidth="1.04"
          strokeLinecap="round"
          fill="none"
          d="M6 6.6h1.15v3.6M5.84 10.2h2.55"
        />
      </svg>
    </button>
  )
}
