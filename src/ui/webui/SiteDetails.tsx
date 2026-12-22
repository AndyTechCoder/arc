import { useEffect, useRef, useState } from 'react'
import type { Profile } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { permissionDefault } from '../../shared/permissions'
import { closePeek, guestAction } from '../browser/navigation'
import { current, get, notifyError, request, toast, useUI } from '../store'
import { siteEdit } from '../settings/Permissions'
import { sizeText } from '../sidebar/Shelf'
import { SitePermissionRows } from './Permissions'

type Usage = { cookies: number; bytes?: number }
type Operation = 'clear' | 'reset'

export function SiteDetails({ profile, origin }: { profile: Profile; origin: string }) {
  const [usage, report] = useState<Usage>()
  const [revision, refresh] = useState(0)
  const [busy, working] = useState(false)
  const [operation, ask] = useState<Operation>()
  const dialog = useRef<HTMLDialogElement>(null)
  const focused = useUI((s) => s.focused)
  const policy = ['javascript', 'images']
    .map(
      (k) => profile.sites[origin]?.permissions?.[k] ?? permissionDefault(k, profile.blockedPermissions),
    )
    .join(':')
  const initial = useRef(policy)
  async function reload() {
    const { page, primary } = current()
    if (!primary || page !== get().peek || webURL(primary.url)?.origin !== origin) return
    await closePeek()
    const now = current().page
    if (now?.id === primary.id && now.url === primary.url) await guestAction('reload', now)
  }
  const guestId = useUI((s) => {
    const { primary } = current(s)
    return primary && webURL(primary.url)?.origin === origin ? s.awake[primary.id]?.guestId : undefined
  })
  useEffect(() => {
    if (!focused) return
    let cancelled = false
    void request('siteUsage', { profileId: profile.id, origin, guestId }).then((result) => {
      if (!cancelled) report(result)
    }, notifyError)
    return () => {
      cancelled = true
    }
  }, [focused, origin, profile.id, guestId, revision])
  useEffect(() => {
    if (!operation) return
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [operation])
  async function confirm() {
    if (!operation || busy) return
    working(true)
    try {
      if (operation === 'clear') {
        await request('clear', { profileId: profile.id, origin, kinds: ['cookies'] })
        refresh((n) => n + 1)
        toast('Site data cleared')
      } else {
        // The site's appearance, zoom and developer tools are separate
        // preferences. Reset just its grants and connected devices.
        await request('forgetDevices', { profileId: profile.id, origin })
        siteEdit(profile.id, origin, (site) => {
          delete site.permissions
          delete site.handlers
        })
        toast('Site permissions reset')
      }
      ask(undefined)
    } catch (e) {
      notifyError(e)
    } finally {
      working(false)
    }
  }
  const host = new URL(origin).host
  const label = usage
    ? [
        usage.bytes !== undefined ? sizeText(usage.bytes) : '',
        usage.cookies + ' cookie' + (usage.cookies === 1 ? '' : 's'),
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Checking…'
  return (
    <section className="ws-site-details" aria-label={'Site settings for ' + origin}>
      <h3>Usage</h3>
      <div className="ws-row site-usage">
        <span className="ws-name" role="status" title="Quota-managed storage and cookies for this host">
          {label}
        </span>
        <button className="ws-button" onClick={() => ask('clear')}>
          Delete data
        </button>
      </div>
      <div className="site-grants">
        <h3>Permissions</h3>
        <button className="ws-button" onClick={() => ask('reset')}>
          Reset permissions
        </button>
      </div>
      {initial.current !== policy && (
        <div className="ws-row site-reload-notice">
          <span className="ws-name">Reload the page to apply these changes.</span>
          {guestId && (
            <button className="ws-button" onClick={() => void reload().catch(notifyError)}>
              Reload
            </button>
          )}
        </div>
      )}
      <SitePermissionRows profile={profile} origin={origin} />
      {operation && (
        <dialog
          ref={dialog}
          aria-label={operation === 'clear' ? 'Delete site data' : 'Reset permissions'}
          onCancel={(e) => {
            e.preventDefault()
            if (!busy) ask(undefined)
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <h2>
            {operation === 'clear'
              ? 'Delete data for ' + host + '?'
              : 'Reset permissions for ' + host + '?'}
          </h2>
          <p>
            {operation === 'clear'
              ? 'You may be signed out of this site and related sites. Locally saved drafts may be lost.'
              : 'The site will use your default permissions again. It will need to ask to reconnect to your devices.'}
          </p>
          <div className="ws-actions">
            <button disabled={busy} className="ws-button" onClick={() => ask(undefined)}>
              Cancel
            </button>
            <button disabled={busy} className="ws-button main" onClick={() => void confirm()}>
              {operation === 'clear' ? 'Delete' : 'Reset'}
            </button>
          </div>
        </dialog>
      )}
    </section>
  )
}
