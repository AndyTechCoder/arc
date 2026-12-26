import { ExternalLink, Link2, LockKeyhole } from 'lucide-react'
import { type MouseEvent } from 'react'
import { current, get, request, update, useUI, present } from '../store'
import { webURL } from '../../shared/urls'
import type { ID } from '../../shared/types'
import { DevicePicker } from './DevicePicker'
import './permission.css'

export function PermissionCard({ pageId }: { pageId: ID }) {
  const permission = useUI((s) => {
    if (!s.permissions.length || !s.focused || s.library || s.panel) return
    const { page, status } = current(s)
    if (page?.id !== pageId) return
    return s.permissions.find(
      (p) => p.guestId === status?.guestId && p.origin === webURL(page.url)?.origin,
    )
  })
  if (!permission) return null
  if (permission.device)
    return <DevicePicker key={permission.id} permission={permission} device={permission.device} />
  const { origin, label, id, guestId } = permission
  const host = webURL(origin)?.host
  // Use the security origin, never a site's mutable title, in a grant.
  const { application, protocol } = permission
  const question = application
    ? '“' + host + '” wants to open “' + label + '”'
    : 'Allow ' + host + ' to ' + label + '?'
  function answer(allow: boolean, save: boolean) {
    if (current().status?.guestId !== guestId || !get().permissions.some((p) => p.id === id)) return
    update((s) => {
      s.permissions = s.permissions.filter((p) => p.id !== id)
    })
    void request('permission', { id, allow, save })
  }
  if (protocol) {
    const previous =
      protocol.previous && protocol.previous !== host ? ' instead of ' + protocol.previous : ''
    const email = protocol.scheme === 'mailto'
    const title =
      email && !previous
        ? 'Make ' + host + ' your default mail app?'
        : 'Allow ' + host + ' to open all ' + label + ' links' + previous + '?'
    return (
      <section className="permission protocol-handler" role="dialog" aria-label={title}>
        <div className="permission-question">
          <span className="permission-badge">
            <Link2 aria-hidden size={15} />
          </span>
          <h3>{title}</h3>
        </div>
        {email && <p className="permission-hint">Only for email links in this Profile.</p>}
        <div className="permission-actions">
          <button className="grant" onClick={() => answer(true, true)}>
            Allow
          </button>
          <button onClick={() => answer(false, true)}>Block</button>
          <button aria-keyshortcuts="Escape" onClick={() => answer(false, false)}>
            Ignore
          </button>
        </div>
      </section>
    )
  }
  if (application)
    return (
      <section className="permission app-link" role="dialog" aria-label={question}>
        <div className="permission-question">
          <span className="permission-badge">
            <ExternalLink aria-hidden size={15} />
          </span>
          <h3>
            <bdi>“{host}”</bdi> wants to open <bdi>“{label}”</bdi>
          </h3>
        </div>
        <div className="permission-actions">
          <button className="grant" onClick={() => answer(true, false)}>
            Open
          </button>
          {application.remember && (
            <button
              onClick={() => answer(true, true)}
              data-tip="Allow this site to open these links in this app"
            >
              Always open
            </button>
          )}
          <button aria-keyshortcuts="Escape" onClick={() => answer(false, false)}>
            Cancel
          </button>
        </div>
      </section>
    )
  async function options(e: MouseEvent) {
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    const chosen = await request('menu', {
      point:
        e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY } : { x: box.left, y: box.bottom + 3 },
      items: [
        { id: 'once', label: 'Allow Once' },
        { id: 'allow', label: 'Always Allow' },
        {},
        { id: 'later', label: 'Not Now' },
        { id: 'deny', label: 'Block' },
      ],
    })
    if (chosen) answer(chosen === 'once' || chosen === 'allow', chosen === 'allow' || chosen === 'deny')
  }
  return (
    <section className="permission" role="dialog" aria-label={question} onContextMenu={options}>
      <div className="permission-question">
        <button
          type="button"
          aria-label="Permission options"
          data-tip="Permission options"
          aria-haspopup="menu"
          className="permission-badge"
          onClick={options}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
            <circle cx="8" cy="3" r="1.25" />
            <path
              d="M6.25 6.4H8v6.6m-2 0h4"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <h3>{question}</h3>
      </div>
      <button
        type="button"
        className="permission-hint"
        aria-label="Change site permissions"
        onClick={(e) => present({ kind: 'site', details: true }, e.currentTarget)}
      >
        Click the <LockKeyhole size={11} aria-hidden /> to change this any time
      </button>
      <div className="permission-actions">
        <button onClick={(e) => answer(false, e.altKey)} data-tip="Hold Option to block permanently">
          Not Now
        </button>
        <button
          className="grant"
          onClick={(e) => answer(true, !e.altKey)}
          data-tip="Hold Option to allow once"
        >
          Allow
        </button>
      </div>
    </section>
  )
}
