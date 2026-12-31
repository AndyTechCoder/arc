import { changeAutomaticPicture } from '../../shared/picture'
import type { Profile } from '../../shared/types'
import { useAutomaticPicture } from '../browser/useAutomaticPicture'
import { siteEdit } from '../settings/Permissions'
import { useUI } from '../store'
import { Row } from './Rows'

// These switches belong to Site Control Center. Use the same overrides
// so an edit here never creates a second, conflicting permission.
type Props = { profile: Profile; origin: string }

export function BlockingControl({ profile, origin }: Props) {
  const filtering = useUI((s) => s.data.settings.blockAds || s.data.settings.blockTrackers)
  const enabled = filtering && !profile.useExtensionBlocker
  const allowed = profile.sites[origin]?.blockAds === false
  const label = 'Ads and trackers'
  return (
    <Row
      label={label}
      icon="privacy:web-asset"
      detail={
        profile.useExtensionBlocker
          ? 'Managed by your ad blocking extension'
          : enabled
            ? 'Use the filters selected in Ad Block Settings'
            : 'The built-in blocker is off in Settings'
      }
    >
      <select
        aria-label={label}
        disabled={!enabled}
        value={enabled && allowed ? 'allow' : 'default'}
        onChange={(e) => {
          const allow = e.target.value === 'allow'
          if (enabled)
            siteEdit(profile.id, origin, (site) => {
              if (allow) site.blockAds = false
              else delete site.blockAds
            })
        }}
      >
        <option value="default">{enabled ? 'Block' : 'Allow'} (default)</option>
        <option value="allow">Allow</option>
      </select>
    </Row>
  )
}

export function PictureControl({ profile, origin }: Props) {
  const enabled = useUI((s) => s.data.settings.pictureInPicture)
  const site = profile.sites[origin]
  const status = useAutomaticPicture(site)
  const secure = origin.startsWith('https://')
  if (!secure && site?.pictureInPicture === undefined && !site?.picturePausedUntil) return null
  const label = 'Automatic picture-in-picture'
  const value = status === 'paused' ? status : site?.pictureInPicture === undefined ? 'default' : status
  return (
    <Row
      label={label}
      icon="settings:picture-in-picture"
      detail={!enabled ? 'Picture in Picture is off in Advanced Settings' : undefined}
    >
      <select
        aria-label={label}
        disabled={!enabled}
        value={enabled ? value : 'default'}
        onChange={(e) => {
          const choice = e.target.value
          if (!enabled) return
          siteEdit(profile.id, origin, (prefs) => {
            if (choice === 'default') {
              delete prefs.picturePausedUntil
              delete prefs.pictureInPicture
            } else if (choice === 'allowed' || choice === 'blocked' || choice === 'paused') {
              changeAutomaticPicture(prefs, choice)
            }
          })
        }}
      >
        <option value="default">{enabled ? 'Allow' : 'Block'} (default)</option>
        <option value="allowed" disabled={!secure}>
          Allow
        </option>
        <option value="blocked">Block</option>
        <option value="paused" disabled={status === 'blocked'}>
          Off for Today
        </option>
      </select>
    </Row>
  )
}
