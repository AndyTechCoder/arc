import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { isDeviceType } from '../../shared/devices'
import {
  canAllowSite,
  removeException,
  saveException,
  type Exception,
} from '../../shared/siteExceptions'
import type { Profile } from '../../shared/types'
import { webURL } from '../../shared/webURL'
import { toast } from '../store'
import { SettingsSurface } from './SettingsDialog'
import { editProfile } from './Rows'
import { SiteIcon } from './SettingsIcons'
import { DefaultSiteIcon, RecentIcon } from './SiteSummary'
import type { ExceptionDraft } from './SiteExceptionDialog'

// Long imported lists should request local icons only around the viewport.
// A domain pattern has no single origin, so it always uses the globe.
const iconListeners = new WeakMap<Element, (visible: boolean) => void>()
let iconObserver: IntersectionObserver | undefined
function ExceptionIcon({ profileId, site }: { profileId: string; site?: string }) {
  const node = useRef<HTMLSpanElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    const current = node.current
    if (!current || !site) return
    iconObserver ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) iconListeners.get(entry.target)?.(entry.isIntersecting)
      },
      { rootMargin: '96px' },
    )
    iconListeners.set(current, show)
    iconObserver.observe(current)
    return () => {
      iconObserver?.unobserve(current)
      iconListeners.delete(current)
    }
  }, [site])
  return (
    <span className="ws-exception-icon" ref={node}>
      {site && visible ? <RecentIcon profileId={profileId} origin={site} /> : <DefaultSiteIcon />}
    </span>
  )
}

function RuleMenu({
  anchor,
  site,
  children,
  dismiss,
}: {
  anchor: HTMLButtonElement
  site: string
  children: ReactNode
  dismiss: () => void
}) {
  const host = useContext(SettingsSurface)?.current
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = menu.current
    if (!host || !box) return
    const position = () => {
      const area = host.getBoundingClientRect()
      const button = anchor.getBoundingClientRect()
      const viewport = anchor.closest('main')?.getBoundingClientRect()
      if (
        !anchor.isConnected ||
        (viewport && (button.top >= viewport.bottom || button.bottom <= viewport.top))
      ) {
        dismiss()
        return
      }
      const width = box.offsetWidth,
        height = box.offsetHeight
      // Like a Chromium action menu, place the popup on whole CSS
      // pixels even when the centered subpage starts between them.
      const x = Math.round(button.right - area.left - width)
      const y = Math.round(button.top - area.top)
      const top = y + height + 4 <= area.height ? y : Math.round(button.bottom - area.top - height)
      box.style.left = Math.max(4, Math.min(x, area.width - width - 4)) + 'px'
      box.style.top = Math.max(4, Math.min(top, area.height - height - 4)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(host)
    observer.observe(box)
    position()
    box.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (e.target instanceof Node && !box.contains(e.target) && !anchor.contains(e.target)) dismiss()
    }
    // The browser may scroll a focused button into view just after its
    // click. Follow that final movement unless the button leaves the pane.
    const scroll = (e: Event) => {
      if (e.target instanceof Node && host.contains(e.target) && !box.contains(e.target)) position()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    host.addEventListener('scroll', scroll, true)
    window.addEventListener('blur', dismiss)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      host.removeEventListener('scroll', scroll, true)
      window.removeEventListener('blur', dismiss)
    }
  }, [host, anchor, dismiss])
  if (!host) return null
  return createPortal(
    <div
      ref={menu}
      className="ws-rule-menu"
      role="menu"
      aria-label={'Site actions for ' + site}
      onKeyDown={(e) => {
        if (e.isDefaultPrevented() || e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || e.key === 'Tab') {
          if (e.key === 'Escape') e.preventDefault()
          e.stopPropagation()
          dismiss()
          anchor.focus({ preventScroll: true })
          return
        }
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        let next = -1
        if (e.key === 'ArrowDown') next = (index + 1) % buttons.length
        else if (e.key === 'ArrowUp') next = (index + buttons.length - 1) % buttons.length
        else if (e.key === 'Home') next = 0
        else if (e.key === 'End') next = buttons.length - 1
        else if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.length === 1 && e.key !== ' ') {
          next = buttons.findIndex((b) => b.textContent?.toLowerCase().startsWith(e.key.toLowerCase()))
        }
        if (next < 0) return
        e.preventDefault()
        e.stopPropagation()
        buttons[next]?.focus()
      }}
    >
      {children}
    </div>,
    host,
  )
}

export function SiteExceptionRow({
  profile,
  permission,
  row,
  label,
  editable,
  detail,
  details,
  edit,
}: {
  profile: Profile
  permission: string
  row: Exception
  label: string
  editable: boolean
  detail?: string
  details?: (site: string) => void
  edit: (draft: ExceptionDraft) => void
}) {
  const [open, show] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => show(false), [])
  const { site, grant, pattern } = row
  const exact = !pattern && webURL(site)?.origin === site && site.length <= 2048
  const canEdit = editable && row.until === undefined
  const canView = exact && !!details
  const next = grant === 'allow' ? 'deny' : 'allow'
  const change = () => {
    if (!exact) return
    dismiss()
    let issue: string | undefined
    editProfile(profile.id, (p) => {
      issue = saveException(p, permission, next, site, row)
    })
    if (issue) toast(issue)
  }
  const remove = () => {
    dismiss()
    editProfile(profile.id, (p) => removeException(p, permission, row))
  }
  const text = (
    <>
      <ExceptionIcon profileId={profile.id} site={exact ? site : undefined} />
      <span className="ws-name">
        <bdi dir="ltr" title={site}>
          {site}
        </bdi>
        {detail && <span className="ws-detail">{detail}</span>}
      </span>
    </>
  )
  return (
    <div
      className="ws-exception"
      role="group"
      aria-label={'Permission for ' + site}
      aria-description={label}
    >
      {canView ? (
        <button
          className="ws-exception-site"
          aria-label={'View site details for ' + site}
          onClick={() => details(site)}
        >
          {text}
          <SiteIcon name="cr:arrow-right" />
        </button>
      ) : (
        <span className="ws-exception-site">{text}</span>
      )}
      {canEdit ? (
        <button
          ref={anchor}
          className="ws-round"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={'More actions for ' + site}
          onClick={() => show(!open)}
        >
          <SiteIcon name="cr:more-vert" />
        </button>
      ) : (
        <button className="ws-round" aria-label={'Remove ' + site} onClick={remove}>
          <SiteIcon name="cr:delete" />
        </button>
      )}
      {open && canEdit && anchor.current && (
        <RuleMenu anchor={anchor.current} site={site} dismiss={dismiss}>
          {exact && (
            <button
              role="menuitem"
              disabled={next === 'allow' && !canAllowSite(permission, site)}
              onClick={change}
            >
              {next === 'deny' ? 'Block' : isDeviceType(permission) ? 'Can ask' : 'Allow'}
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              dismiss()
              anchor.current?.focus({ preventScroll: true })
              edit({ grant, previous: row })
            }}
          >
            Edit
          </button>
          <button role="menuitem" onClick={remove}>
            Remove
          </button>
        </RuleMenu>
      )}
    </div>
  )
}
