import type { Grant, Profile, SitePreferences } from './types'
import { siteGrant } from './permissions'
import { webURL } from './webURL'

// Timestamps describe only the decisions that are still in force. A
// reset removes the timestamp too, with no separate log of past grants.
export function notePermissionChanges(
  site: SitePreferences,
  before: SitePreferences['permissions'],
  now = Date.now(),
) {
  const changes = site.permissionChanges
  if (changes) {
    for (const key of Object.keys(changes)) if (!site.permissions?.[key]) delete changes[key]
    if (!Object.keys(changes).length) delete site.permissionChanges
  }
  for (const [key, grant] of Object.entries(site.permissions ?? {})) {
    if (grant !== siteGrant(before, key)) (site.permissionChanges ??= {})[key] = now
  }
}

// Match Chromium's recent_site_settings_helper.cc. Surface Location,
// Camera, Microphone, Notifications and Background sync first, then the
// remaining changes from newest to oldest.
const priority = ['geolocation', 'media:video', 'media:audio', 'notifications', 'background-sync']
function rank(key: string) {
  const i = priority.indexOf(key)
  return i === -1 ? priority.length : i
}

type Change = { key: string; grant: Grant; time: number }

export function recentPermissions(profile: Pick<Profile, 'sites'>, names: ReadonlyMap<string, string>) {
  const rows: { origin: string; time: number; items: Change[] }[] = []
  for (const [origin, site] of Object.entries(profile.sites)) {
    if (!site.permissionChanges || !site.permissions || webURL(origin)?.origin !== origin) continue
    const items: Change[] = []
    let latest = 0
    for (const [key, time] of Object.entries(site.permissionChanges)) {
      const grant = site.permissions[key]
      if (
        !names.has(key) ||
        !Number.isSafeInteger(time) ||
        time <= 0 ||
        (grant !== 'allow' && grant !== 'deny')
      )
        continue
      latest = Math.max(latest, time)
      items.push({ key, grant, time })
    }
    if (latest) rows.push({ origin, time: latest, items })
  }

  rows.sort((a, b) => b.time - a.time || a.origin.localeCompare(b.origin))
  const cutoff = rows[3]?.time ?? 0
  return rows.slice(0, 3).map(({ origin, items }) => {
    const visible = items
      .filter((item) => item.time >= cutoff)
      .sort((a, b) => rank(a.key) - rank(b.key) || b.time - a.time)
    const sentences: string[] = []
    for (const grant of ['allow', 'deny'] as const) {
      const labels = visible.filter((item) => item.grant === grant).map((item) => names.get(item.key)!)
      if (!labels.length) continue
      const summary =
        labels.length <= 2 ? labels.join(', ') : labels[0] + ' and ' + (labels.length - 1) + ' more'
      sentences.push((grant === 'allow' ? 'Allowed ' : 'Blocked ') + summary)
    }
    return { origin, detail: sentences.join('. ') + (sentences.length > 1 ? '.' : '') }
  })
}
