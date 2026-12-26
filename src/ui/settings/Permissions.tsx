import { type Grant, type Profile, type SitePreferences } from '../../shared/types'
import { appGrantLabel } from '../../shared/appLinks'
import { isDeviceType } from '../../shared/devices'
import { setGrant, siteGrant, profileDefault } from '../../shared/permissions'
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
  ['usb', 'USB devices'],
  ['hid', 'HID devices'],
  ['serial', 'Serial ports'],
  ['bluetooth', 'Bluetooth devices'],
  ['local-network', 'Local network'],
  ['loopback-network', 'Apps on device'],
  ['sensors', 'Motion sensors'],
  ['javascript', 'JavaScript'],
  ['images', 'Images'],
  ['sound', 'Sound'],
  ['popups', 'Pop-ups'],
  ['automatic-downloads', 'Automatic downloads'],
  ['screen-wake-lock', 'Screen wake lock'],
  ['persistent-storage', 'Persistent storage'],
  ['background-sync', 'Background sync'],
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
      .filter((key) => key !== 'media' && !permissions.some(([k]) => k === key))
      .map((key) => [key, appGrantLabel(key) ?? key] as const),
  ]
  return (
    <div className="site-permissions">
      {all.map(([key, label]) => {
        if (only && key !== only) return null
        const value = siteGrant(active, key)
        return (
          <div className="permission-choice" key={key}>
            <span>{label}</span>
            <Choice
              label={label}
              value={value ?? 'ask'}
              onChange={(value) =>
                siteEdit(profile.id, origin, (site) => {
                  const grants = (site.permissions ??= {})
                  setGrant(grants, key, value === 'ask' ? undefined : (value as Grant))
                })
              }
            >
              <option value="ask">
                {profileDefault(profile, key, origin) === 'deny'
                  ? 'Block (default)'
                  : profileDefault(profile, key, origin) === 'allow'
                    ? 'Allow (default)'
                    : 'Ask'}
              </option>
              <option value="allow">{isDeviceType(key) ? 'Can ask' : 'Allow'}</option>
              <option value="deny">Block</option>
            </Choice>
          </div>
        )
      })}
    </div>
  )
}
