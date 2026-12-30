import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { settingsPages, type SettingsRoute } from '../../shared/browserSettings'
import { recentPermissions } from '../../shared/siteActivity'
import { profileDefault } from '../../shared/permissions'
import type { Profile } from '../../shared/types'
import { request } from '../store'
import { Jump } from './Rows'
import { SiteIcon } from './SettingsIcons'
import { categories, description, permissionCategory } from './SiteCategories'
import { protocolBehavior } from './ProtocolHandlers'
import { useCookieLabel } from './ThirdPartyCookies'

const names = new Map(
  categories.map((item) => {
    const label = settingsPages[item.route]
    return [
      item.key,
      ['javascript', 'hid', 'usb', 'midi', 'bluetooth'].includes(item.key) ? label : label.toLowerCase(),
    ]
  }),
)

function RecentIcon({ profileId, origin }: { profileId: string; origin: string }) {
  const [image, show] = useState<string>()
  useEffect(() => {
    let active = true
    const load = () =>
      void request('permissionIcon', { profileId, origin })
        .then((value) => {
          if (active) show(value)
        })
        .catch(() => {})
    load()
    const off = window.arc.on('visitRecorded', (p) => {
      if (p === profileId) load()
    })
    return () => {
      active = false
      off()
    }
  }, [profileId, origin])
  return image ? (
    <img className="ws-icon" src={image} alt="" draggable={false} />
  ) : (
    <SiteIcon name="settings:language" className="ws-icon" />
  )
}

function More({
  label,
  open,
  onChange,
  children,
}: {
  label: string
  open: boolean
  onChange: () => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <>
      <button className="ws-row ws-site-more" aria-expanded={open} aria-controls={id} onClick={onChange}>
        <span className="ws-name">{label}</span>
        <SiteIcon name="cr:keyboard-arrow-down" />
      </button>
      <div className="ws-site-fold" id={id} inert={!open}>
        <div>{children}</div>
      </div>
    </>
  )
}

type Groups = { permissions: boolean; content: boolean }
export type SiteReturn = Groups & {
  scroll: number
  label: string
  profile: string
  page: string
  reload: number | undefined
}

export function SiteIndex({
  profile,
  go,
  details,
  previous,
  remember,
}: {
  profile: Profile
  go: (route: SettingsRoute) => void
  details: (origin: string) => void
  previous?: SiteReturn
  remember: (state: Groups & { label: string }) => void
}) {
  const [permissions, togglePermissions] = useState(!!previous?.permissions)
  const [content, toggleContent] = useState(!!previous?.content)
  const recent = useMemo(() => recentPermissions(profile, names), [profile.sites])
  const cookies = useCookieLabel()
  const arrow = <SiteIcon name="cr:chevron-right" className="ws-site-arrow" />
  function category(route: SettingsRoute) {
    const item = permissionCategory(route)!
    const denied = profileDefault(profile, item.key) === 'deny'
    let detail: string | undefined = description(item, denied)
    if (item.key === 'automatic-fullscreen') detail = undefined
    if (item.key === 'geolocation')
      detail = denied ? 'Don’t allow sites to see your location' : 'Sites can ask for your location'
    if (item.key === 'background-sync')
      detail = denied
        ? 'Don’t allow closed sites to finish sending or receiving data'
        : 'Recently closed sites can finish sending and receiving data'
    return (
      <Jump
        key={route}
        icon={item.icon}
        label={settingsPages[route]}
        detail={detail}
        action={() => go(route)}
      >
        {arrow}
      </Jump>
    )
  }
  return (
    <div
      className="ws-site-index"
      onClickCapture={(e) => {
        const row = (e.target as Element).closest('button.ws-row')
        const label = row?.getAttribute('aria-label')
        if (label) remember({ permissions, content, label })
      }}
    >
      <h3>Recent activity</h3>
      {recent.length ? (
        recent.map(({ origin, detail }) => {
          const url = new URL(origin)
          return (
            <button
              key={origin}
              className="ws-row ws-site-entry"
              aria-label={url.host}
              title={origin}
              onClick={() => details(origin)}
            >
              <RecentIcon profileId={profile.id} origin={origin} />
              <span className="ws-name">
                <bdi>{url.hostname}</bdi>
                {url.protocol !== 'https:' && (
                  <span className="ws-site-scheme"> — {url.protocol.slice(0, -1)}</span>
                )}
                <span className="ws-detail">{detail}</span>
              </span>
              <SiteIcon className="ws-site-arrow" name="cr:arrow-right" />
            </button>
          )
        })
      ) : (
        <div className="ws-row ws-site-empty">No recently changed permissions</div>
      )}
      <Jump label="View permissions and data stored across sites" action={() => go('content/all')}>
        {arrow}
      </Jump>
      <h3>Permissions</h3>
      {category('content/location')}
      {category('content/camera')}
      {category('content/microphone')}
      {category('content/notifications')}
      <Jump
        icon="privacy:vr180-create2d"
        label="Embedded content"
        detail={cookies}
        action={() => go('content/storageAccess')}
      >
        {arrow}
      </Jump>
      <More
        label="Additional permissions"
        open={permissions}
        onChange={() => togglePermissions((v) => !v)}
      >
        {category('content/backgroundSync')}
        {category('content/sensors')}
        {category('content/automaticDownloads')}
        <Jump
          icon="privacy:protocol-handler"
          label="Protocol handlers"
          detail={protocolBehavior(profile.blockProtocolHandlers)}
          action={() => go('handlers')}
        >
          {arrow}
        </Jump>
        {category('content/midiDevices')}
        {category('content/usbDevices')}
        {category('content/serialPorts')}
        {category('content/hidDevices')}
        {category('content/bluetoothDevices')}
        {category('content/clipboard')}
        {category('content/idleDetection')}
        {category('content/windowManagement')}
        {category('content/localFonts')}
        {category('content/keyboardLock')}
        {category('content/pointerLock')}
        {category('content/screenWakeLock')}
        {category('content/localNetwork')}
        {category('content/loopbackNetwork')}
      </More>
      <h3>Content</h3>
      <Jump
        label="Third-party cookies"
        icon="privacy:cookie"
        detail={cookies}
        action={() => go('cookies')}
      >
        {arrow}
      </Jump>
      {category('content/javascript')}
      {category('content/images')}
      {category('content/popups')}
      <More label="Additional content settings" open={content} onChange={() => toggleContent((v) => !v)}>
        {category('content/sound')}
        <Jump label="Zoom levels" icon="privacy:zoom-in" action={() => go('content/zoomLevels')}>
          {arrow}
        </Jump>
        <Jump label="PDF documents" icon="privacy:drive-pdf" action={() => go('content/pdfDocuments')}>
          {arrow}
        </Jump>
        {category('content/persistentStorage')}
        {category('content/automaticFullScreen')}
      </More>
    </div>
  )
}
