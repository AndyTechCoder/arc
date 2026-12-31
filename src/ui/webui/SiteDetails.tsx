import { useEffect, useRef, useState } from 'react'
import { SettingsDialog } from './SettingsDialog'
import { SiteIcon } from './SettingsIcons'
import type { Profile } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { resetSiteGrants } from '../../shared/browsingData'
import { sitePermission } from '../../shared/permissions'
import { closePeek, guestAction } from '../browser/navigation'
import { current, get, notifyError, request, toast, useUI } from '../store'
import { siteEdit } from '../settings/Permissions'
import { sizeText } from '../sidebar/Shelf'
import { SitePermissionRows } from './Permissions'

type Usage = { cookies: number; bytes?: number }
type Operation = 'clear' | 'reset'

// The scheme is significant for permissions. Only elide it on HTTPS,
// preserving ports and the brackets on IPv6 hosts.
export function siteTitle(origin: string) {
  return origin.replace(/^https:\/\//, '')
}

function usageLabel(usage?: Usage | null) {
  if (usage === null) return 'Usage unavailable'
  if (!usage) return 'Checking…'
  const { cookies, bytes } = usage
  const summary = []
  if (bytes === undefined) summary.push('Storage unavailable')
  else if (bytes) summary.push(sizeText(bytes))
  if (cookies) summary.push(cookies + (cookies === 1 ? ' cookie' : ' cookies'))
  return summary.join(' · ') || 'No measured usage'
}

export function SiteDetails({
  profile,
  origin,
  visible,
}: {
  profile: Profile
  origin: string
  visible: boolean
}) {
  const [usage, report] = useState<Usage | null>()
  const [revision, refresh] = useState(0)
  const [busy, working] = useState(false)
  const [operation, ask] = useState<Operation>()
  const focused = useUI((s) => s.focused)
  const policy = [
    sitePermission(profile, origin, 'javascript'),
    sitePermission(profile, origin, 'images'),
    profile.sites[origin]?.blockAds === false,
  ].join(':')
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
    if (!focused || !visible) return
    let cancelled = false
    void request('siteUsage', { profileId: profile.id, origin }).then(
      (result) => {
        if (!cancelled) report(result)
      },
      (error) => {
        if (!cancelled) {
          report(null)
          notifyError(error)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [focused, visible, origin, profile.id, revision])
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
        siteEdit(profile.id, origin, resetSiteGrants)
        toast('Site permissions reset')
      }
      ask(undefined)
    } catch (e) {
      notifyError(e)
    } finally {
      working(false)
    }
  }
  const host = siteTitle(origin)
  const empty = usage?.bytes === 0 && !usage.cookies
  return (
    <section className="ws-site-details" aria-label={'Site settings for ' + origin}>
      <h3>Usage</h3>
      <div className="ws-row site-usage" data-empty={empty}>
        <span
          className="ws-name"
          role="status"
          title="Quota-managed storage and cookies for this host. Local storage and cached pages can be missing from the count."
        >
          {usageLabel(usage)}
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
      <SitePermissionRows profile={profile} origin={origin} details />
      {operation && (
        <SettingsDialog
          className="ws-exception-dialog ws-site-decision"
          title={operation === 'clear' ? 'Delete site data' : 'Reset permissions'}
          close={() => {
            if (!busy) ask(undefined)
          }}
        >
          {operation === 'clear' ? (
            <>
              <h2>Delete site data?</h2>
              <p>
                Data and cookies stored by <bdi dir="ltr">{host}</bdi> will be deleted.
              </p>
              <ul>
                <li>
                  <SiteIcon name="all-sites:logout-custom" />
                  You may be signed out of this site and related sites
                </li>
                <li>
                  <SiteIcon name="all-sites:offline-custom" />
                  Offline data and local drafts will be deleted
                </li>
                <li>
                  <SiteIcon name="settings:devices" />
                  The site will need to ask to reconnect to your devices
                </li>
              </ul>
            </>
          ) : (
            <>
              <h2>Reset permissions?</h2>
              <p>
                The next time you visit, <bdi dir="ltr">{host}</bdi> will use default permissions
              </p>
            </>
          )}
          <div className="ws-actions">
            <button disabled={busy} className="ws-button" onClick={() => ask(undefined)}>
              Cancel
            </button>
            <button disabled={busy} className="ws-button main" onClick={() => void confirm()}>
              {operation === 'clear' ? 'Delete' : 'Reset'}
            </button>
          </div>
        </SettingsDialog>
      )}
    </section>
  )
}
