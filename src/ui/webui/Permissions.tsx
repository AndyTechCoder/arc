import { Fragment, useState } from 'react'
import { BlockingControl, PictureControl } from './SiteControls'
import { Download, PanelsTopLeft, X } from 'lucide-react'
import { SiteIcon } from './SettingsIcons'
import { SiteExceptionRow } from './SiteExceptionRow'
import { SiteExceptionDialog, type ExceptionDraft } from './SiteExceptionDialog'
import { categories, description, permissionCategory, type Permission } from './SiteCategories'
import { CookieLink } from './ThirdPartyCookies'
import { ProtocolHandlers } from './ProtocolHandlers'
import { settingsPages } from '../../shared/browserSettings'
import { activeBoost } from '../../shared/boost'
import { removeZoom, zoomExceptions, zoomLabel } from '../../shared/pageZoom'
import { isDeviceType } from '../../shared/devices'
import {
  changePresentation,
  hasPresentation,
  presentationFor,
  type RequestKind,
} from '../../shared/requestPresentation'
import {
  setGrant,
  siteGrant,
  profileDefault,
  secureControlOrigin,
  permissionDefault,
} from '../../shared/permissions'
import type { Grant, Profile } from '../../shared/types'
import { activeSiteBlocks, matchingBlocks } from '../../shared/sitePatterns'
import { patchWorkspace, useUI } from '../store'
import { siteBlockDeadline, siteEdit, useSiteRestrictions } from '../settings/Permissions'
import { editProfile, Row, type SectionProps } from './Rows'

function exceptions(p: Profile, key: string) {
  return Object.keys(p.sites)
    .filter((site) => siteGrant(p.sites[site]?.permissions, key))
    .sort()
}

function ChoiceIcon({ icon: Icon }: { icon: Permission['icon'] }) {
  return typeof Icon === 'string' ? <SiteIcon name={Icon} /> : <Icon size={20} aria-hidden="true" />
}

function RequestDisplay({ profile, kind }: { profile: Profile; kind: RequestKind }) {
  const selected = presentationFor(profile, kind)
  return (
    <>
      <h3>How to show requests</h3>
      <div className="ws-radios ws-presentation" role="radiogroup" aria-label="How to show requests">
        {(
          [
            ['quiet', 'Collapse all requests in the address bar'],
            ['adaptive', 'Collapse unwanted requests (recommended)'],
            ['expand', 'Expand all requests'],
          ] as const
        ).map(([mode, text]) => (
          <label className="ws-row" key={mode}>
            <input
              type="radio"
              name={'display-' + kind}
              checked={selected === mode}
              onChange={() => editProfile(profile.id, (p) => changePresentation(p, kind, mode))}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </>
  )
}

function PermissionDetail({
  profile: p,
  item,
  details,
  filter = '',
}: {
  profile: Profile
  item: Permission
  details?: (site: string) => void
  filter?: string
}) {
  const fullScreen = item.key === 'automatic-fullscreen'
  const canAdd =
    !fullScreen && !['geolocation', 'media:video', 'media:audio', 'sensors', 'midi'].includes(item.key)
  const query = filter.trim().toLowerCase()
  const matches = (site: string) => !query || site.toLowerCase().includes(query)
  const blocked = profileDefault(p, item.key) === 'deny'
  const sites = exceptions(p, item.key).filter(matches)
  const blocks = activeSiteBlocks(p)
  const patterns = Object.keys(blocks)
    .filter((site) => blocks[site].includes(item.key) && matches(site))
    .sort()
  const [draft, add] = useState<ExceptionDraft>()

  return (
    <>
      <span className="ws-explanation">{item.explanation}</span>
      {!fullScreen && (
        <>
          <h3>Default behavior</h3>
          <span className="ws-explanation">
            Sites automatically follow this setting when you visit them
          </span>
          <div
            className="ws-radios"
            role="radiogroup"
            aria-label="Default behavior"
            data-switch={item.key === 'sensors' || !!permissionDefault(item.key)}
          >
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
                  <ChoiceIcon icon={value ? (item.blockedIcon ?? item.icon) : item.icon} />
                  <span>
                    {description(item, value)}
                    {value && item.warning && <span className="ws-detail">{item.warning}</span>}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {!blocked && hasPresentation(item.key) && <RequestDisplay profile={p} kind={item.key} />}
      {isDeviceType(item.key) && (
        <span className="ws-explanation">
          You choose which devices to share with each site. Sites can never pick one for you.
        </span>
      )}
      {item.key === 'popups' && (
        <span className="ws-explanation">
          Blocking pop-ups still lets you follow links and open new tabs. You can review blocked windows
          in the address bar.
        </span>
      )}
      <h3>Customized behaviors</h3>
      <span className="ws-explanation">
        Sites listed below follow a custom setting instead of the default
      </span>
      {draft && (
        <SiteExceptionDialog
          profile={p}
          permission={item.key}
          draft={draft}
          close={() => add(undefined)}
        />
      )}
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
              {canAdd && (
                <button
                  className="ws-button"
                  aria-label={grant === 'allow' ? 'Add allowed site' : 'Add blocked site'}
                  onClick={() => add({ grant })}
                >
                  Add
                </button>
              )}
            </Row>
            {!list.length && !rules.length && (
              <span className="ws-explanation">{query ? 'No results found' : 'No sites added'}</span>
            )}
            {rules.map((pattern) => {
              const deadline = siteBlockDeadline(p, pattern, item.key)
              const detail = [
                pattern.includes('[*.]') ? 'Includes subdomains' : '',
                pattern.startsWith('*://') ? 'HTTP and HTTPS' : '',
                pattern.endsWith(':*') ? 'All ports' : '',
                deadline,
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <SiteExceptionRow
                  key={'rule:' + pattern}
                  profile={p}
                  permission={item.key}
                  row={{
                    site: pattern,
                    grant: 'deny',
                    pattern: true,
                    until: deadline ? p.timedSiteBlocks?.[pattern]?.[item.key] : undefined,
                  }}
                  editable={canAdd}
                  label={label}
                  detail={detail}
                  edit={add}
                />
              )
            })}
            {list.map((site) => (
              <SiteExceptionRow
                key={site}
                profile={p}
                permission={item.key}
                row={{ site, grant, pattern: false }}
                editable={canAdd}
                label={label}
                details={details}
                edit={add}
              />
            ))}
          </section>
        )
      })}
    </>
  )
}

function siteLabel(item: Permission) {
  switch (item.key) {
    case 'popups':
      return 'Pop-ups and redirects'
    case 'local-fonts':
      return 'Fonts'
    default:
      return settingsPages[item.route]
  }
}

export function SitePermissionRows({
  profile: p,
  origin,
  details = false,
}: {
  profile: Profile
  origin: string
  details?: boolean
}) {
  const grants = p.sites[origin]?.permissions
  const rules = matchingBlocks(p.blockedSitePatterns, origin, p.timedSiteBlocks)
  const restricted = useSiteRestrictions(p.id, origin)
  return categories.map((item) => {
    const owners = restricted?.[item.key]
    const rule = rules.find(([, keys]) => keys.includes(item.key))
    const label = details ? siteLabel(item) : settingsPages[item.route]
    const device = isDeviceType(item.key)
    const sound = item.key === 'sound'
    const blockLabel = sound ? 'Mute' : 'Block'
    const byDefault = profileDefault(p, item.key)
    return (
      <Fragment key={item.key}>
        <Row
          label={label}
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
            aria-label={label}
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
              {rule || byDefault === 'deny'
                ? blockLabel
                : sound
                  ? 'Automatic'
                  : byDefault === 'allow'
                    ? 'Allow'
                    : 'Ask'}{' '}
              {rule ? '(site rule)' : '(default)'}
            </option>
            {device && <option value="deny">Block</option>}
            <option
              value="allow"
              disabled={
                (item.key === 'keyboardLock' || item.key === 'automatic-fullscreen') &&
                !secureControlOrigin(origin)
              }
            >
              {device ? 'Ask' : 'Allow'}
            </option>
            {!device && <option value="deny">{blockLabel}</option>}
          </select>
        </Row>
        {details && item.key === 'popups' && <BlockingControl profile={p} origin={origin} />}
        {details && item.key === 'local-fonts' && <PictureControl profile={p} origin={origin} />}
      </Fragment>
    )
  })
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
  const { profile, route } = props
  if (route === 'content/storageAccess')
    return (
      <>
        <p className="ws-explanation">
          Sites you visit can embed content from other sites, such as images, ads and videos.
        </p>
        <h3>Default behavior</h3>
        <p className="ws-explanation">
          Third-party cookie settings control whether these sites can use information they’ve saved about
          you. Arc Rebuilt can’t grant access to an individual embedded site.
        </p>
        <CookieLink {...props} />
      </>
    )
  const boosts = useUI((s) => (s.data.settings.boosts ? s.data.boosts : undefined))
  if (route === 'handlers') return <ProtocolHandlers {...props} />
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
    return (
      <PermissionDetail
        key={item.key}
        item={item}
        profile={profile}
        filter={props.siteFilter}
        details={props.viewSite}
      />
    )
  return null
}
