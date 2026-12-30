import { useEffect, useState } from 'react'
import {
  Monitor,
  MousePointer2,
  SlidersHorizontal,
  Download,
  PanelsTopLeft,
  X,
  type LucideIcon,
} from 'lucide-react'
import { SiteIcon, type SiteIconName } from './SettingsIcons'
import { ProtocolHandlers, protocolBehavior } from './ProtocolHandlers'
import { settingsPages, type SettingsRoute } from '../../shared/browserSettings'
import { activeBoost } from '../../shared/boost'
import { removeZoom, zoomExceptions, zoomLabel } from '../../shared/pageZoom'
import { isDeviceType } from '../../shared/devices'
import {
  setGrant,
  siteGrant,
  permissionDefault,
  profileDefault,
  secureControlOrigin,
} from '../../shared/permissions'
import type { Grant, Profile } from '../../shared/types'
import {
  activeSiteBlocks,
  contentPattern,
  matchingBlocks,
  patternLimit,
  setPatternBlock,
} from '../../shared/sitePatterns'
import { asAddress, webURL } from '../../shared/urls'
import { notifyError, patchWorkspace, request, toast, useUI } from '../store'
import { siteBlockDeadline, siteEdit, useSiteRestrictions } from '../settings/Permissions'
import { editProfile, Group, Jump, Row, type SectionProps } from './Rows'

type Permission = {
  route: SettingsRoute
  key: string
  description: string
  icon: LucideIcon | SiteIconName
}
const categories: Permission[] = [
  {
    route: 'content/location',
    key: 'geolocation',
    description: 'see your location',
    icon: 'settings:location-on',
  },
  { route: 'content/camera', key: 'media:video', description: 'use your camera', icon: 'cr:videocam' },
  {
    route: 'content/microphone',
    key: 'media:audio',
    description: 'use your microphone',
    icon: 'privacy:mic',
  },
  {
    route: 'content/sensors',
    key: 'sensors',
    description: 'use motion sensors',
    icon: 'privacy:sensors',
  },
  {
    route: 'content/notifications',
    key: 'notifications',
    description: 'send notifications',
    icon: 'privacy:notifications',
  },
  {
    route: 'content/javascript',
    key: 'javascript',
    description: 'use JavaScript',
    icon: 'privacy:code',
  },
  { route: 'content/images', key: 'images', description: 'show images', icon: 'privacy:imagesmode' },
  {
    route: 'content/popups',
    key: 'popups',
    description: 'send pop-ups',
    icon: 'cr:open-in-new',
  },
  {
    route: 'content/automaticDownloads',
    key: 'automatic-downloads',
    description: 'automatically download multiple files',
    icon: 'cr:download',
  },
  {
    route: 'content/backgroundSync',
    key: 'background-sync',
    description: 'sync in the background',
    icon: 'cr:sync',
  },
  { route: 'content/sound', key: 'sound', description: 'play sound', icon: 'privacy:volume-up' },
  {
    route: 'content/screenWakeLock',
    key: 'screen-wake-lock',
    description: 'keep the screen awake',
    icon: Monitor,
  },
  {
    route: 'content/persistentStorage',
    key: 'persistent-storage',
    description: 'store persistent data',
    icon: 'privacy:database',
  },
  {
    route: 'content/clipboard',
    key: 'clipboard-read',
    description: 'read your clipboard',
    icon: 'privacy:content-paste',
  },
  {
    route: 'content/pointerLock',
    key: 'pointerLock',
    description: 'lock your mouse pointer',
    icon: MousePointer2,
  },
  {
    route: 'content/keyboardLock',
    key: 'keyboardLock',
    description: 'override your keyboard input',
    icon: 'settings20:keyboard-lock',
  },
  {
    route: 'content/automaticFullScreen',
    key: 'automatic-fullscreen',
    description: 'enter full screen automatically',
    icon: 'cr:fullscreen',
  },
  {
    route: 'content/localFonts',
    key: 'local-fonts',
    description: 'use fonts installed on your device',
    icon: 'privacy:font-download',
  },
  {
    route: 'content/usbDevices',
    key: 'usb',
    description: 'connect to USB devices',
    icon: 'privacy:usb',
  },
  {
    route: 'content/hidDevices',
    key: 'hid',
    description: 'connect to HID devices',
    icon: 'privacy:videogame-asset',
  },
  {
    route: 'content/serialPorts',
    key: 'serial',
    description: 'connect to serial ports',
    icon: 'privacy:developer-board',
  },
  {
    route: 'content/bluetoothDevices',
    key: 'bluetooth',
    description: 'connect to Bluetooth devices',
    icon: 'settings:bluetooth',
  },
  {
    route: 'content/midiDevices',
    key: 'midi',
    description: 'connect to MIDI devices',
    icon: 'privacy:piano',
  },
  {
    route: 'content/idleDetection',
    key: 'idle-detection',
    description: 'know when you’re actively using your device',
    icon: 'settings:devices',
  },
  {
    route: 'content/windowManagement',
    key: 'window-management',
    description: 'manage windows on all your displays',
    icon: 'privacy:select-window',
  },
  {
    route: 'content/localNetwork',
    key: 'local-network',
    description: 'access other devices on your local network',
    icon: 'settings20:router',
  },
  {
    route: 'content/loopbackNetwork',
    key: 'loopback-network',
    description: 'access other apps and services on this device',
    icon: 'settings20:desktop-windows',
  },
]
export function permissionCategory(route: SettingsRoute) {
  return categories.find((item) => item.route === route)
}

function description(item: Permission, blocked?: boolean) {
  if (item.key === 'automatic-fullscreen')
    return 'Sites cannot enter full screen automatically unless you allow them to'
  const direct = item.key === 'popups' || permissionDefault(item.key) === 'allow'
  return (
    (blocked ? 'Don’t allow sites to ' : direct ? 'Sites can ' : 'Sites can ask to ') + item.description
  )
}

function exceptions(p: Profile, key: string) {
  return Object.keys(p.sites)
    .filter((site) => siteGrant(p.sites[site]?.permissions, key))
    .sort()
}

function PermissionDetail({
  profile: p,
  item,
  filter = '',
}: {
  profile: Profile
  item: Permission
  filter?: string
}) {
  const fullScreen = item.key === 'automatic-fullscreen'
  const keyboard = item.key === 'keyboardLock'
  const query = filter.trim().toLowerCase()
  const matches = (site: string) => !query || site.toLowerCase().includes(query)
  const blocked = profileDefault(p, item.key) === 'deny'
  const sites = exceptions(p, item.key).filter(matches)
  const blocks = activeSiteBlocks(p)
  const patterns = Object.keys(blocks)
    .filter((site) => blocks[site].includes(item.key) && matches(site))
    .sort()
  const [draft, add] = useState<Grant>()
  const [input, edit] = useState('')
  const [error, fail] = useState('')
  function change(origin: string, grant?: Grant) {
    siteEdit(p.id, origin, (site) => setGrant((site.permissions ??= {}), item.key, grant))
  }
  return (
    <>
      {fullScreen && (
        <span className="ws-explanation">
          Sites use this feature to enter full screen automatically. Typically, entering full screen
          requires user interaction.
        </span>
      )}
      {keyboard && (
        <span className="ws-explanation">
          Sites use this feature to override the input of your keyboard, like for games or remote desktop
          apps
        </span>
      )}
      {!fullScreen && (
        <>
          <h3>Default behavior</h3>
          <span className="ws-explanation">
            {isDeviceType(item.key)
              ? 'You choose which devices to share with each site. Sites can never pick one for you.'
              : item.key === 'popups'
                ? 'Blocking pop-ups still lets you follow links and open new tabs. You can review blocked windows in the address bar.'
                : 'Sites automatically follow this setting when you visit them.'}
          </span>
          <div className="ws-radios" role="radiogroup" aria-label="Default behavior">
            {[false, true].map((value) => (
              <label key={String(value)} className="ws-row">
                <input
                  type="radio"
                  name={'permission-' + item.key}
                  checked={value === blocked}
                  onChange={() => {
                    editProfile(p.id, (q) => {
                      const keys = new Set(q.blockedPermissions)
                      if (item.key === 'popups') {
                        if (value) delete q.allowPopups
                        else q.allowPopups = true
                        keys.delete(item.key)
                      } else if (value) keys.add(item.key)
                      else keys.delete(item.key)
                      q.blockedPermissions = [...keys]
                    })
                  }}
                />
                <span>
                  {keyboard && (
                    <SiteIcon
                      name={value ? 'settings20:keyboard-lock-off' : 'settings20:keyboard-lock'}
                    />
                  )}{' '}
                  {description(item, value)}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      <h3>Customized behaviors</h3>
      <span className="ws-explanation">
        Sites listed below follow a custom setting instead of the default.
      </span>
      {(['deny', 'allow'] as const).map((grant) => {
        const label =
          (grant === 'allow'
            ? isDeviceType(item.key)
              ? 'Allowed to ask to '
              : 'Allowed to '
            : 'Not allowed to ') + item.description
        const list = sites.filter((site) => siteGrant(p.sites[site]?.permissions, item.key) === grant)
        const rules = grant === 'deny' ? patterns : []
        return (
          <section className="ws-site-list" key={grant}>
            <Row label={label}>
              {!fullScreen && (
                <button
                  className="ws-button"
                  aria-label={grant === 'allow' ? 'Add allowed site' : 'Add blocked site'}
                  onClick={() => {
                    edit('')
                    fail('')
                    add(grant)
                  }}
                >
                  Add
                </button>
              )}
            </Row>
            {draft === grant && (
              <form
                className="ws-editor"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (input.includes('*')) {
                    if (grant !== 'deny') return fail('Enter a single site to allow access.')
                    const scope = contentPattern(input.trim().replace(/^(https?:\/\/)?\*\./i, '$1[*.]'))
                    if (!scope || !('pattern' in scope))
                      return fail('Enter a site or a pattern such as [*.]example.com.')
                    if (!blocks[scope.pattern] && Object.keys(blocks).length >= patternLimit)
                      return fail('Remove another rule before adding a site pattern.')
                    editProfile(p.id, (q) => setPatternBlock(q, scope.pattern, item.key, true))
                    add(undefined)
                    return
                  }
                  const url = webURL(asAddress(input) ?? '')
                  if (!url || url.pathname !== '/' || url.search || url.hash)
                    return fail('Enter a site address without a path, such as https://example.com.')
                  if (keyboard && grant === 'allow' && !secureControlOrigin(url.origin))
                    return fail('Enter a secure site address.')
                  change(url.origin, grant)
                  add(undefined)
                }}
              >
                <input
                  required
                  maxLength={2048}
                  aria-label="Site"
                  spellCheck={false}
                  value={input}
                  onChange={(e) => {
                    edit(e.target.value)
                    fail('')
                  }}
                  placeholder="https://example.com"
                  autoFocus
                />
                {grant === 'deny' && (
                  <span className="ws-explanation">
                    Use [*.]example.com to include subdomains on HTTP and HTTPS, or https://example.com:*
                    for all HTTPS ports.
                  </span>
                )}
                {error && <p role="alert">{error}</p>}
                <div className="ws-actions">
                  <button type="button" className="ws-button" onClick={() => add(undefined)}>
                    Cancel
                  </button>
                  <button className="ws-button main">Add</button>
                </div>
              </form>
            )}
            {!list.length && !rules.length && (
              <span className="ws-explanation">{query ? 'No results found' : 'No sites added'}</span>
            )}
            {rules.map((pattern) => (
              <Row
                key={'rule:' + pattern}
                label={pattern}
                detail={
                  [
                    pattern.includes('[*.]') ? 'Includes subdomains' : '',
                    pattern.startsWith('*://') ? 'HTTP and HTTPS' : '',
                    pattern.endsWith(':*') ? 'All ports' : '',
                    siteBlockDeadline(p, pattern, item.key),
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Site rule'
                }
              >
                <button
                  className="ws-round"
                  aria-label={'Remove ' + pattern}
                  onClick={() => editProfile(p.id, (q) => setPatternBlock(q, pattern, item.key, false))}
                >
                  <X size={18} />
                </button>
              </Row>
            ))}
            {list.map((site) => (
              <Row key={site} label={site}>
                <select
                  aria-label={'Permission for ' + site}
                  value={grant}
                  onChange={(e) => change(site, e.target.value as Grant)}
                >
                  <option
                    value="allow"
                    disabled={(keyboard || fullScreen) && !secureControlOrigin(site)}
                  >
                    {isDeviceType(item.key) ? 'Can ask' : 'Allow'}
                  </option>
                  <option value="deny">Block</option>
                </select>
                <button className="ws-round" aria-label={'Remove ' + site} onClick={() => change(site)}>
                  <X size={18} />
                </button>
              </Row>
            ))}
          </section>
        )
      })}
    </>
  )
}

export function SitePermissionRows({ profile: p, origin }: { profile: Profile; origin: string }) {
  const grants = p.sites[origin]?.permissions
  const rules = matchingBlocks(p.blockedSitePatterns, origin, p.timedSiteBlocks)
  const restricted = useSiteRestrictions(p.id, origin)
  return categories.map((item) => {
    const owners = restricted?.[item.key]
    const rule = rules.find(([, keys]) => keys.includes(item.key))
    return (
      <Row
        key={item.key}
        label={settingsPages[item.route]}
        icon={item.icon}
        detail={
          owners?.length
            ? 'Blocked by ' + owners.join(', ')
            : rule && !siteGrant(grants, item.key)
              ? ['Blocked by ' + rule[0], siteBlockDeadline(p, rule[0], item.key)]
                  .filter(Boolean)
                  .join(' · ')
              : undefined
        }
      >
        <select
          aria-label={settingsPages[item.route]}
          value={owners?.length ? 'deny' : (siteGrant(grants, item.key) ?? 'default')}
          disabled={!!owners?.length}
          onChange={(e) => {
            const value = e.target.value
            siteEdit(p.id, origin, (s) =>
              setGrant(
                (s.permissions ??= {}),
                item.key,
                value === 'default' ? undefined : (value as Grant),
              ),
            )
          }}
        >
          <option value="default">
            {rule
              ? 'Block'
              : profileDefault(p, item.key) === 'deny'
                ? 'Block'
                : profileDefault(p, item.key) === 'allow'
                  ? 'Allow'
                  : 'Ask'}{' '}
            {rule ? '(site rule)' : '(default)'}
          </option>
          <option
            value="allow"
            disabled={
              (item.key === 'keyboardLock' || item.key === 'automatic-fullscreen') &&
              !secureControlOrigin(origin)
            }
          >
            {isDeviceType(item.key) ? 'Can ask' : 'Allow'}
          </option>
          <option value="deny">Block</option>
        </select>
      </Row>
    )
  })
}

// List actual cookie domains alongside saved permission origins. Never infer
// how much site storage exists from the number of cookies.
export function AllSites({ profile: p, search }: SectionProps & { search?: string }) {
  const [counts, setCounts] = useState<{ domain: string; count: number }[]>([])
  const [localQuery, filter] = useState('')
  const query = search ?? localQuery
  const [active, select] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, ask] = useState(false)
  const [revision, refresh] = useState(0)
  const focused = useUI((s) => s.focused)
  useEffect(() => {
    if (!focused) return
    let done = false
    void request('siteCounts', p.id).then((list) => {
      if (!done) setCounts(list)
    }, notifyError)
    return () => {
      done = true
    }
  }, [p.id, focused, revision])
  const map = new Map<string, number>()
  for (const origin of Object.keys(p.sites)) if (webURL(origin)?.origin === origin) map.set(origin, 0)
  for (const { domain, count } of counts) {
    const origin = 'https://' + domain
    map.set(origin, count)
  }
  const matches = (site: string) => site.toLowerCase().includes(query.trim().toLowerCase())
  const blocks = activeSiteBlocks(p)
  const patterns = Object.keys(blocks).filter(matches).sort()
  const sites = Array.from(map.keys())
    .filter(matches)
    .sort((a, b) => new URL(a).host.localeCompare(new URL(b).host))
  async function clear(site: string) {
    setBusy(true)
    try {
      await request('clear', { profileId: p.id, origin: site, kinds: ['cookies'] })
      refresh((n) => n + 1)
      ask(false)
      toast('Site data cleared')
    } catch (e) {
      notifyError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {search === undefined && (
        <div className="ws-site-search">
          <input
            aria-label="Search sites"
            placeholder="Search sites"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </div>
      )}
      <span className="ws-explanation">
        Sites with cookies or saved settings in {p.name}. Cookie counts are grouped by domain.
      </span>
      {!sites.length && !patterns.length && (
        <Row label={query ? 'No results found' : 'No saved sites'} />
      )}
      {patterns.map((pattern) => {
        const blockId = 'rule:' + pattern
        const blocked = categories.filter(({ key }) => blocks[pattern].includes(key))
        return (
          <section key={blockId} className="ws-site-list">
            <Jump
              label={pattern}
              icon={SlidersHorizontal}
              detail={'Blocked · ' + blocked.map(({ route }) => settingsPages[route]).join(', ')}
              action={() => {
                select(blockId === active ? '' : blockId)
                ask(false)
              }}
            />
            {active === blockId && (
              <div className="ws-expanded">
                {blocked.map(({ key, route, icon }) => (
                  <Row
                    key={key}
                    label={settingsPages[route]}
                    icon={icon}
                    detail={siteBlockDeadline(p, pattern, key)}
                  >
                    <button
                      className="ws-button"
                      aria-label={'Remove block for ' + settingsPages[route]}
                      onClick={() => editProfile(p.id, (q) => setPatternBlock(q, pattern, key, false))}
                    >
                      Remove
                    </button>
                  </Row>
                ))}
              </div>
            )}
          </section>
        )
      })}
      {sites.map((site) => {
        const count = map.get(site)!
        const saved = p.sites[site]
        return (
          <section key={site} className="ws-site-list">
            <Jump
              label={site}
              icon={SlidersHorizontal}
              detail={[
                count ? count + (count === 1 ? ' cookie' : ' cookies') : '',
                saved ? 'Saved settings' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              action={() => {
                select(site === active ? '' : site)
                ask(false)
              }}
            />
            {active === site && (
              <div className="ws-expanded">
                <SitePermissionRows profile={p} origin={site} />
                {confirm ? (
                  <>
                    <Row
                      label="Delete site data?"
                      detail={
                        'You may be signed out of ' +
                        new URL(site).hostname +
                        ' and related sites. Local drafts may be lost.'
                      }
                    />
                    <div className="ws-actions">
                      <button disabled={busy} className="ws-button" onClick={() => ask(false)}>
                        Cancel
                      </button>
                      <button
                        disabled={busy}
                        className="ws-button main"
                        onClick={() => void clear(site)}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="ws-actions">
                    <button
                      className="ws-button"
                      disabled={!saved}
                      onClick={() => {
                        editProfile(p.id, (q) => {
                          delete q.sites[site]
                        })
                        void request('forgetDevices', { profileId: p.id, origin: site }).catch(
                          notifyError,
                        )
                      }}
                    >
                      Reset site settings
                    </button>
                    <button className="ws-button" onClick={() => ask(true)}>
                      Delete data
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        )
      })}
    </>
  )
}
function pdfLabel(download?: boolean) {
  return download ? 'Download PDFs' : 'Open PDFs in Arc'
}

function PDFDocuments({ profile }: SectionProps) {
  return (
    <>
      <p className="ws-explanation">
        Sites sometimes publish PDFs, like documents, contracts, and forms
      </p>
      <h3>Default behavior</h3>
      <span className="ws-explanation">
        Sites automatically follow this setting when you visit them.
      </span>
      <div className="ws-radios" role="radiogroup" aria-label="Default behavior">
        {[true, false].map((download) => {
          const Icon = download ? Download : PanelsTopLeft
          return (
            <label className="ws-row" key={String(download)}>
              <input
                type="radio"
                name="pdf-documents"
                checked={!!profile.downloadPDFs === download}
                onChange={() =>
                  editProfile(profile.id, (p) => {
                    p.downloadPDFs = download
                  })
                }
              />
              <Icon size={20} aria-hidden />
              {pdfLabel(download)}
            </label>
          )
        })}
      </div>
    </>
  )
}

export function Permissions(props: SectionProps) {
  const { profile, route, go } = props
  const boosts = useUI((s) => (s.data.settings.boosts ? s.data.boosts : undefined))
  if (route === 'handlers') return <ProtocolHandlers {...props} />
  if (route === 'content/all') return <AllSites {...props} />
  if (route === 'content/pdfDocuments') return <PDFDocuments {...props} />
  if (route === 'content/zoomLevels') {
    const sites = zoomExceptions(profile, boosts)
    if (!sites.length) return <p className="ws-explanation">No sites added</p>
    return (
      <>
        {sites.map(({ host, factor }) => (
          <Row key={host} label={host}>
            <span>{zoomLabel(factor)}</span>
            <button
              className="ws-round"
              aria-label={'Remove zoom level for ' + host}
              title="Remove zoom level"
              onClick={() =>
                patchWorkspace((data) => {
                  const p = data.profiles.find((item) => item.id === profile.id)
                  if (p) removeZoom(p, host, activeBoost(data, profile.id, 'https://' + host))
                })
              }
            >
              <X size={18} />
            </button>
          </Row>
        ))}
      </>
    )
  }
  const item = permissionCategory(route)
  if (item)
    return <PermissionDetail key={item.key} item={item} profile={profile} filter={props.siteFilter} />
  return (
    <>
      <Group>
        <Jump
          label="View permissions and data stored across sites"
          icon="privacy:database"
          action={() => go('content/all')}
        />
        <Jump
          icon="privacy:protocol-handler"
          label="Protocol handlers"
          detail={protocolBehavior(profile.blockProtocolHandlers)}
          action={() => go('handlers')}
        />
        <Jump icon="privacy:zoom-in" label="Zoom levels" action={() => go('content/zoomLevels')} />
        <Jump
          icon="privacy:drive-pdf"
          label="PDF documents"
          detail={pdfLabel(profile.downloadPDFs)}
          action={() => go('content/pdfDocuments')}
        />
      </Group>
      <h3>Permissions</h3>
      {categories.map((category) => (
        <Jump
          key={category.key}
          icon={category.icon}
          label={settingsPages[category.route]}
          detail={description(category, profileDefault(profile, category.key) === 'deny')}
          action={() => go(category.route)}
        />
      ))}
    </>
  )
}
