import { type Grant, type Profile, type SitePreferences } from '../../shared/types'
import { notePermissionChanges } from '../../shared/siteActivity'
import { appGrantLabel } from '../../shared/appLinks'
import { matchingBlocks, setPatternBlock } from '../../shared/sitePatterns'
import { isDeviceType } from '../../shared/devices'
import { setGrant, siteGrant, profileDefault, secureControlOrigin } from '../../shared/permissions'
import { useEffect, useState } from 'react'
import type { ContentOwners } from '../../shared/extensionContent'
import { patchWorkspace, request, notifyError } from '../store'
import { Choice } from './Fields'

export const permissions = [
  ['media:video', 'Camera'],
  ['media:audio', 'Microphone'],
  ['geolocation', 'Location'],
  ['notifications', 'Notifications'],
  ['clipboard-read', 'Clipboard'],
  ['pointerLock', 'Mouse lock'],
  ['keyboardLock', 'Keyboard override'],
  ['automatic-fullscreen', 'Automatic full screen'],
  ['local-fonts', 'Fonts on this device'],
  ['midi', 'MIDI devices'],
  ['idle-detection', 'Your device use'],
  ['window-management', 'Window management'],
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

export function siteBlockDeadline(profile: Profile, pattern: string, key: string) {
  const until = profile.timedSiteBlocks?.[pattern]?.[key]
  if (!until || profile.blockedSitePatterns?.[pattern]?.includes(key)) return
  return 'Expires ' + new Date(until).toLocaleString()
}

export function siteEdit(profileId: string, origin: string, edit: (site: SitePreferences) => void) {
  patchWorkspace((d) => {
    const p = d.profiles.find((p) => p.id === profileId)
    if (!p) return
    const site = (p.sites[origin] ??= {})
    const timed = p.timedSiteBlocks?.[origin]
    const before = { ...site.permissions }
    edit(site)
    notePermissionChanges(site, before, Date.now(), p.removeUnusedPermissions)
    if (timed)
      for (const key of Object.keys(timed)) {
        if (siteGrant(before, key) !== siteGrant(site.permissions, key))
          setPatternBlock(p, origin, key, false)
      }
    if (site.permissions && !Object.keys(site.permissions).length) delete site.permissions
    if (!Object.keys(site).length) delete p.sites[origin]
  })
}
// Ask only for restrictions on the selected origin. Do not copy the
// extension's rule list into synchronized settings or the page renderer.
export function useSiteRestrictions(profileId: string, origin: string) {
  const [active, show] = useState<{ profileId: string; origin: string; owners: ContentOwners }>()
  useEffect(() => {
    let epoch = 0
    const refresh = () => {
      const current = ++epoch
      void request('siteRestrictions', { profileId, origin }).then((owners) => {
        if (epoch === current) show({ profileId, origin, owners })
      }, notifyError)
    }
    const stop = window.arc.on('extensionsChanged', (id) => {
      if (id === profileId) refresh()
    })
    refresh()
    return () => {
      epoch++
      stop()
    }
  }, [profileId, origin])
  return active?.profileId === profileId && active.origin === origin ? active.owners : undefined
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
  const rules = profile.timedSiteBlocks
    ? matchingBlocks(profile.blockedSitePatterns, origin, profile.timedSiteBlocks)
    : []
  const restricted = useSiteRestrictions(profile.id, origin)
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
        if (restricted?.[key]?.length)
          return (
            <div className="permission-choice" key={key}>
              <span>{label}</span>
              <span>Blocked by {restricted[key].join(', ')}</span>
            </div>
          )
        const value = siteGrant(active, key)
        const block = !value && rules.find(([, keys]) => keys.includes(key))
        const ends = block && siteBlockDeadline(profile, block[0], key)
        return (
          <div className="permission-choice" key={key}>
            <span>
              {label}
              {ends && <small className="permission-expiry">{ends}</small>}
            </span>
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
              <option
                value="allow"
                disabled={
                  (key === 'keyboardLock' || key === 'automatic-fullscreen') &&
                  !secureControlOrigin(origin)
                }
              >
                {isDeviceType(key) ? 'Can ask' : 'Allow'}
              </option>
              <option value="deny">Block</option>
            </Choice>
          </div>
        )
      })}
    </div>
  )
}
