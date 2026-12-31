import { useState, useRef, useCallback } from 'react'
import { SiteListIcon, SiteActionsMenu } from './SiteListControls'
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
import { editProfile } from './Rows'
import { SiteIcon } from './SettingsIcons'
import type { ExceptionDraft } from './SiteExceptionDialog'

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
      <SiteListIcon profileId={profile.id} site={exact ? site : undefined} />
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
        <SiteActionsMenu anchor={anchor.current} site={site} dismiss={dismiss}>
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
        </SiteActionsMenu>
      )}
    </div>
  )
}
