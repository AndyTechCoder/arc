import { type Grant, type Profile, type SitePreferences } from '../../shared/types'
import { patchWorkspace } from '../store'
import { Choice } from './Fields'

export const permissions = [
  ['media:video', 'Camera'],
  ['media:audio', 'Microphone'],
  ['geolocation', 'Location'],
  ['notifications', 'Notifications'],
  ['clipboard-read', 'Clipboard'],
  ['pointerLock', 'Mouse lock'],
  ['local-fonts', 'Fonts on this device'],
  ['midi', 'MIDI devices'],
  ['local-network', 'Local network'],
] as const

export function siteEdit(profileId: string, origin: string, edit: (site: SitePreferences) => void) {
  patchWorkspace((d) => {
    const p = d.profiles.find((p) => p.id === profileId)
    if (!p) return
    const site = (p.sites[origin] ??= {})
    edit(site)
    if (site.permissions && !Object.keys(site.permissions).length) delete site.permissions
    if (!Object.keys(site).length) delete p.sites[origin]
  })
}
export function SitePermissions({
  profile,
  origin,
  only,
}: {
  profile: Profile
  origin: string
  only?: string
}) {
  const active = profile.sites[origin]?.permissions
  const all: ReadonlyArray<readonly [string, string]> = [
    ...permissions,
    ...Object.keys(active ?? {})
      .filter((key) => !permissions.some(([k]) => k === key))
      .map((key) => [key, key === 'media' ? 'Camera and microphone' : key] as const),
  ]
  return (
    <div className="site-permissions">
      {all.map(([key, label]) => {
        if (only && key !== only) return null
        const value = active?.[key] ?? (key.startsWith('media:') ? active?.media : undefined)
        return (
          <div className="permission-choice" key={key}>
            <span>{label}</span>
            <Choice
              label={label}
              value={value ?? 'ask'}
              onChange={(value) =>
                siteEdit(profile.id, origin, (site) => {
                  const grants = (site.permissions ??= {})
                  if (key.startsWith('media:') && grants.media) {
                    const other = key === 'media:video' ? 'media:audio' : 'media:video'
                    grants[other] ??= grants.media
                    delete grants.media
                  }
                  if (value === 'ask') delete grants[key]
                  else grants[key] = value as Grant
                })
              }
            >
              <option value="ask">Ask</option>
              <option value="allow">Allow</option>
              <option value="deny">Block</option>
            </Choice>
          </div>
        )
      })}
    </div>
  )
}
