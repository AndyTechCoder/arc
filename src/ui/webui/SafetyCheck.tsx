import type { MouseEvent } from 'react'
import {
  finishPermissionReview,
  undoPermissionReview,
  unusedSites,
  type ReviewChange,
} from '../../shared/unusedPermissions'
import { request, toast, useUI } from '../store'
import { ReviewHeading, names, RecentIcon } from './SiteSummary'
import { SiteIcon } from './SettingsIcons'
import { editProfile, type SectionProps } from './Rows'

export function SafetyCheck({ profile, go }: SectionProps) {
  const version = useUI((s) => s.version)
  const chromium = useUI((s) => s.chromium)
  const filling = !profile.disabledFill?.includes('passwords')
  const rows = unusedSites(profile)
  function finish(origin?: string) {
    const changes: ReviewChange[] = []
    editProfile(profile.id, (p) => {
      for (const row of rows) {
        if (origin && origin !== row.origin) continue
        const update = finishPermissionReview(p, row.origin, !!origin)
        if (update) changes.push(update)
      }
    })
    if (!changes.length) return
    const text = origin
      ? 'Permissions allowed again for ' + origin
      : 'Review complete for ' + changes.length + (changes.length === 1 ? ' site' : ' sites')
    toast(text, 'Undo', () => editProfile(profile.id, (p) => undoPermissionReview(p, changes)))
  }
  async function options(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const result = await request('menu', {
      point: { x: box.left, y: box.bottom + 2 },
      items: [{ id: 'settings', label: 'Site settings' }],
    })
    if (result === 'settings') go('content')
  }
  return (
    <section className="ws-safety">
      <h3>Safety at a glance</h3>
      <div className="ws-safety-grid">
        <button className="ws-card" onClick={() => go('passwords')}>
          <SiteIcon name="cr:info-filled" />
          <strong>Password filling is {filling ? 'on' : 'off'}</strong>
          <span>Review saved logins and autofill for this Profile</span>
        </button>
        <button className="ws-card" onClick={() => go('help')}>
          <SiteIcon name="cr:info-filled" />
          <strong>Arc Rebuilt {version}</strong>
          <span>Chromium {chromium}</span>
        </button>
        <button className="ws-card" data-warnings={!!profile.httpsFirst} onClick={() => go('security')}>
          <SiteIcon name={profile.httpsFirst ? 'cr:check-circle' : 'cr:info-filled'} />
          <strong>HTTPS warnings are {profile.httpsFirst ? 'on' : 'off'}</strong>
          <span>
            {profile.httpsFirst === 'strict'
              ? 'Warn for public and private sites'
              : profile.httpsFirst
                ? 'Warn for public sites'
                : 'Manage secure connection warnings'}
          </span>
        </button>
      </div>
      <h3>Safety recommendations</h3>
      {rows.length ? (
        <div className="ws-card ws-review">
          <div className="ws-review-header">
            <ReviewHeading count={rows.length} />
            <button className="ws-button" onClick={() => finish()}>
              Got it
            </button>
            <button
              className="ws-round"
              aria-label="More actions"
              aria-haspopup="menu"
              onClick={(e) => void options(e)}
            >
              <SiteIcon name="cr:more-vert" />
            </button>
          </div>
          {rows.map(({ origin, keys }) => (
            <div className="ws-review-site" key={origin}>
              <RecentIcon origin={origin} profileId={profile.id} />
              <span className="ws-name">
                <bdi>{origin}</bdi>
                <span className="ws-detail">
                  You haven’t visited recently. Arc Rebuilt removed{' '}
                  {keys.map((key) => names.get(key)).join(', ')}.
                </span>
              </span>
              <button
                className="ws-round"
                aria-label={'Allow permissions again for ' + origin}
                title="Allow again"
                onClick={() => finish(origin)}
              >
                <SiteIcon name="settings20:undo" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="ws-card ws-review-empty">
          <SiteIcon name="cr:check-circle" />
          <span>No recently removed permissions to review</span>
          <button className="ws-button" onClick={() => go('content')}>
            Site settings
          </button>
        </div>
      )}
    </section>
  )
}
