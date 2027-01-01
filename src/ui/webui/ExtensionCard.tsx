import { useEffect, useState, type ReactNode } from 'react'
import { BrowserSwitch } from './BrowserSwitch'
import { ArrowLeft, ChevronRight, ExternalLink, RotateCw, Settings, X } from 'lucide-react'
import {
  limitedSitesNotice,
  nativeMessagingNotice,
  permissionLabel,
} from '../../shared/extensionCompatibility'
import { searchOrigin } from '../../shared/urls'
import type { ExtensionInfo, ExtensionView, Requests } from '../../shared/bridge'
import { InspectView } from './ExtensionViews'
import type { Profile } from '../../shared/types'
import { request } from '../store'
import { openURL } from '../browser/navigation'
import { pinExtension } from '../browser/site'

export function ExtensionIcon({ item, size = 36 }: { item: ExtensionInfo; size?: number }) {
  return item.icon ? (
    <img alt="" src={item.icon} width={size} height={size} />
  ) : (
    <span
      aria-hidden="true"
      className="ex-icon"
      style={{ width: size, height: size, fontSize: size * 0.39 }}
    >
      {Array.from(item.name)[0]?.toUpperCase()}
    </span>
  )
}

export function ExtensionSwitch({
  label,
  value,
  toggle,
  disabled,
  children,
}: {
  label: string
  value: boolean
  toggle: () => void
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <BrowserSwitch className="ex-switch" label={label} value={value} disabled={disabled} change={toggle}>
      {children}
    </BrowserSwitch>
  )
}

export interface ExtensionControls {
  item: ExtensionInfo
  profile: Profile
  views: ReadonlyMap<string, ExtensionView[]>
  busy: boolean
  run: (op: Requests['extensions'][0]['op'], id?: string, permission?: string) => void
  remove: (item: ExtensionInfo) => void
  go: (view: string) => void
}

function Reload({ item, busy, run }: ExtensionControls) {
  return item.unpacked && !item.disabled ? (
    <button
      className="ws-round"
      aria-label="Reload"
      title="Reload"
      disabled={busy}
      onClick={() => run('reload', item.id)}
    >
      <RotateCw size={15} strokeWidth={2.4} />
    </button>
  ) : null
}
function Enable({ item, busy, run }: ExtensionControls) {
  return (
    <ExtensionSwitch
      label={'Enable ' + item.name}
      value={!item.disabled}
      disabled={busy}
      toggle={() => run(item.disabled ? 'enable' : 'disable', item.id)}
    />
  )
}

export function ExtensionCard(props: ExtensionControls) {
  const { item, profile, go, remove, busy } = props
  const dev = profile.extensionDeveloperMode
  const views = dev && !item.disabled ? props.views.get(item.id) : undefined
  return (
    <article className="extension-row ex-card" aria-label={item.name} data-disabled={!!item.disabled}>
      <div className="ex-main">
        <div className="ex-iconbox">
          <ExtensionIcon item={item} />
          {item.unpacked && (
            <span
              className="ex-source"
              role="img"
              aria-label="Unpacked extension"
              title="Unpacked extension"
            >
              <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M3 3h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm2 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z"
                />
                <path d="M1 5h2v2H1zm0 4h2v2H1zm12-4h2v2h-2zm0 4h2v2h-2z" />
              </svg>
            </span>
          )}
        </div>
        <div className="ex-info">
          <div className="ex-name">
            <h3 className="truncate" title={item.name} dir="auto">
              {item.name}
            </h3>
            {dev && <span>{item.version}</span>}
          </div>
          <p className="ex-description" dir="auto">
            {!item.disabled && item.updates?.state === 'review' && (
              <button type="button" className="ex-review-link" onClick={() => go(item.id)}>
                Review update
              </button>
            )}
            {item.description}
          </p>
          {dev && <div className="ex-id">ID: {item.id}</div>}
          {!!views?.length && (
            <div className="ex-inspect-row">
              <span>Inspect views</span>
              <InspectView profileId={profile.id} view={views[0]} comma={views.length > 1} />
              {views.length > 1 && (
                <button type="button" className="ex-inspect" onClick={() => go(item.id)}>
                  {views.length - 1} more…
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="ex-strip">
        <button className="ws-button" onClick={() => go(item.id)}>
          Details
        </button>
        <button
          className="ws-button"
          aria-label={'Remove ' + item.name}
          onClick={() => remove(item)}
          disabled={busy}
        >
          Remove
        </button>
        <i className="spacer" />
        <Reload {...props} />
        <Enable {...props} />
      </div>
    </article>
  )
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ex-detail-section" data-section={label}>
      <h3>{label}</h3>
      {children}
    </div>
  )
}
function Link({
  children,
  action,
  section,
  target,
}: {
  children: ReactNode
  action: () => void
  section?: string
  target?: boolean
}) {
  return (
    <button
      className="ex-detail-link"
      data-section={section}
      aria-current={target ? 'location' : undefined}
      onClick={action}
    >
      {children}
      <ExternalLink size={16} />
    </button>
  )
}
function StoreUpdates({ item, run, busy }: ExtensionControls) {
  const update = item.updates
  if (!update || item.unpacked) return null
  const checking = update.state === 'checking'
  const review = update.state === 'review'
  const checked =
    update.checked &&
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
      update.checked,
    )
  const label = checking
    ? 'Checking for updates…'
    : review
      ? 'Version ' + update.version + ' needs your approval.'
      : update.state === 'failed'
        ? 'Couldn’t update. Try again.'
        : update.state === 'updated'
          ? 'Updated to ' + item.version + ' · ' + checked
          : checked
            ? 'Last checked ' + checked
            : ''
  return (
    <div className="ex-detail-section ex-updates">
      <ExtensionSwitch
        label="Automatic updates"
        value={update.automatic}
        disabled={busy || (item.disabled && !update.automatic)}
        toggle={() => run(update.automatic ? 'disableUpdates' : 'enableUpdates', item.id)}
      >
        Automatic updates
      </ExtensionSwitch>
      <p>
        {item.disabled
          ? 'Turn on the extension to check for updates.'
          : 'Check the Chrome Web Store every six hours and install updates. Changes to access require approval.'}
      </p>
      {!item.disabled && (
        <div className="ex-update-actions">
          <span role="status">{label}</span>
          <button
            className="ws-button"
            disabled={busy || checking}
            onClick={() => run('checkUpdate', item.id)}
          >
            {review ? 'Review update' : 'Check for updates'}
          </button>
        </div>
      )}
    </div>
  )
}
export function ExtensionDetails(props: ExtensionControls & { optionsTarget: boolean }) {
  const { item, profile, run, remove, go } = props
  const controlsSearch = profile.extensionSearch?.id === item.id
  const [size, setSize] = useState('')
  const dev = profile.extensionDeveloperMode
  const views = dev && !item.disabled ? props.views.get(item.id) : undefined
  const pinned = profile.pinnedExtensions?.includes(item.id) ?? false
  useEffect(() => {
    let live = true
    void request('extensionSize', { profileId: profile.id, id: item.id })
      .then((n) => {
        if (live) setSize(n < 1024 ** 2 ? '< 1 MB' : (n / 1024 ** 2).toFixed(1) + ' MB')
      })
      .catch(() => {
        if (live) setSize('Unavailable')
      })
    return () => {
      live = false
    }
  }, [item, profile.id])
  return (
    <section className="ex-details ex-card">
      <div className="ex-detail-title">
        <button className="ws-round" aria-label="Back to extensions" onClick={() => go('list')}>
          <ArrowLeft size={17} />
        </button>
        <ExtensionIcon item={item} size={24} />
        <h2 className="truncate" dir="auto">
          {item.name}
        </h2>
        <Reload {...props} />
      </div>
      <div className="ex-enabled">
        <span>{item.disabled ? 'Off' : 'On'}</span>
        <Enable {...props} />
      </div>
      {props.optionsTarget && (item.disabled || !item.options) && (
        <Info label="Extension options">
          {item.disabled
            ? 'This extension is off. Its settings are unavailable.'
            : 'This version has no options page.'}
        </Info>
      )}
      {item.limitedSites && (
        <Info label="Site limits in Arc">{limitedSitesNotice(item.siteLimits)}</Info>
      )}
      {item.description && (
        <Info label="Description">
          <p dir="auto">{item.description}</p>
        </Info>
      )}
      <Info label="Version">{item.version}</Info>
      {item.keyword && (
        <Info label="Command Bar shortcut">
          Type <b>{item.keyword}</b> and press Tab to send your next search to this extension.
        </Info>
      )}
      <StoreUpdates {...props} />
      <Info label="Size">{size || 'Calculating…'}</Info>
      {dev && <Info label="ID">{item.id}</Info>}
      {dev && (
        <Info label="Inspect views">
          <ul>
            {!views?.length ? (
              <li>No active views</li>
            ) : (
              views.map((view, i) => (
                <li key={view.key}>
                  <InspectView profileId={profile.id} view={view} index={i} />
                </li>
              ))
            )}
          </ul>
        </Info>
      )}
      {dev && item.worker && <Info label="Service worker">{item.worker}</Info>}
      <Info label="Permissions">
        {item.permissions?.length ? (
          <ul>
            {item.permissions.map((s) => (
              <li key={s}>{permissionLabel(s)}</li>
            ))}
          </ul>
        ) : (
          'No special permissions'
        )}
      </Info>
      {!!item.optionalPermissions?.length && (
        <Info label="Optional permissions">
          <ul>
            {item.optionalPermissions.map((s, _, permissions) => (
              <li key={s} className="ex-optional-permission">
                <span>{permissionLabel(s, true)}</span>
                {permissions.length > 1 && (
                  <button
                    className="ws-round"
                    type="button"
                    title={`Remove ${s} permission`}
                    aria-label={`Remove ${s} permission`}
                    disabled={props.busy}
                    onClick={() => run('revokeOptional', item.id, s)}
                  >
                    <X size={16} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="ex-review-link"
            disabled={props.busy}
            onClick={() => run('revokeOptional', item.id)}
          >
            Remove optional access
          </button>
        </Info>
      )}
      {item.nativeMessaging && <Info label="Desktop app">{nativeMessagingNotice}</Info>}
      {item.searchOverride && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Use as default search engine"
            value={controlsSearch}
            disabled={props.busy || (!!item.disabled && !controlsSearch)}
            toggle={() => run(controlsSearch ? 'revokeSearch' : 'grantSearch', item.id)}
          >
            Use as default search engine
          </ExtensionSwitch>
          <p>
            Send web searches from this Profile to{' '}
            <bdi>{searchOrigin(item.searchOverride.template)}</bdi>. Turning this off restores your
            previous search engine.
          </p>
        </div>
      )}
      {item.historyAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow access to browsing history"
            value={item.historyAccess}
            disabled={props.busy || (!!item.disabled && !item.historyAccess)}
            toggle={() => run(item.historyAccess ? 'revokeHistory' : 'grantHistory', item.id)}
          >
            Allow access to browsing history
          </ExtensionSwitch>
          <p>
            Read addresses, page titles and visit times in this Profile, including imported visits.
            You’ll be asked before any changes.
          </p>
        </div>
      )}
      {item.privacyAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow privacy settings"
            value={item.privacyAccess}
            disabled={props.busy || (!!item.disabled && !item.privacyAccess)}
            toggle={() => run(item.privacyAccess ? 'revokePrivacy' : 'grantPrivacy', item.id)}
          >
            Allow privacy settings
          </ExtensionSwitch>
          <p>
            {item.privacyReview
              ? 'See and restrict hyperlink auditing and page preloading in this Profile.'
              : 'See and restrict hyperlink auditing, page preloading and online search suggestions in this Profile.'}{' '}
            {!item.referrerReview &&
              'See and restrict the referrer setting without receiving addresses. '}
            {!item.doNotTrackReview && 'See and turn on Do Not Track for this Profile. '}
            {!item.translationReview &&
              'See and restrict translation offers and automatic translation without receiving page text. '}
            {!item.rtcReview && 'See and restrict WebRTC network routes for calls. '}
            {!item.fillReview &&
              'See and restrict address and payment autofill settings without access to saved entries. '}
            Turning this off restores your settings.
          </p>
          {item.privacyReview && (
            <>
              <p>
                This extension needs a separate approval to see and restrict the search suggestion
                setting. This does not share what you type.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantPrivacy', item.id)}
              >
                Allow search suggestion controls
              </button>
            </>
          )}
          {item.referrerReview && (
            <>
              <p>
                This extension needs separate approval to see and restrict the referrer setting. It won’t
                receive the addresses of pages you visit.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantReferrerPrivacy', item.id)}
              >
                Allow referrer controls
              </button>
            </>
          )}
          {item.doNotTrackReview && (
            <>
              <p>
                This extension needs separate approval to see and turn on Do Not Track. Sites can still
                collect and use your browsing data.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantDoNotTrackPrivacy', item.id)}
              >
                Allow Do Not Track controls
              </button>
            </>
          )}
          {item.translationReview && (
            <>
              <p>
                This extension needs separate approval to see and restrict translation offers and
                automatic translation. It won’t receive page text.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantTranslationPrivacy', item.id)}
              >
                Allow translation controls
              </button>
            </>
          )}
          {item.rtcReview && (
            <>
              <p>
                This extension needs separate approval to see and restrict WebRTC network routes.
                Restricting routes can affect call quality.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantRtcPrivacy', item.id)}
              >
                Allow WebRTC controls
              </button>
            </>
          )}
          {item.fillReview && (
            <>
              <p>
                This extension needs separate approval to see and restrict address and payment autofill
                settings. This does not share saved entries.
              </p>
              <button
                type="button"
                className="ws-button"
                disabled={props.busy || item.disabled}
                onClick={() => run('grantFillPrivacy', item.id)}
              >
                Allow autofill controls
              </button>
            </>
          )}
        </div>
      )}
      {item.fontSettingsAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow font settings"
            value={item.fontSettingsAccess}
            disabled={props.busy || (!!item.disabled && !item.fontSettingsAccess)}
            toggle={() =>
              run(item.fontSettingsAccess ? 'revokeFontSettings' : 'grantFontSettings', item.id)
            }
          >
            Allow font settings
          </ExtensionSwitch>
          <p>
            List installed fonts and change the default fonts and sizes for new tabs in this Profile.
            Turning this off removes this extension’s choices.
            {!!item.fontSettingCount &&
              ' ' +
                item.fontSettingCount +
                (item.fontSettingCount === 1 ? ' saved setting.' : ' saved settings.')}
          </p>
        </div>
      )}
      {item.siteRulesAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow site restrictions"
            value={item.siteRulesAccess}
            disabled={props.busy || (!!item.disabled && !item.siteRulesAccess)}
            toggle={() => run(item.siteRulesAccess ? 'revokeSiteRules' : 'grantSiteRules', item.id)}
          >
            Allow site restrictions
          </ExtensionSwitch>
          <p>
            Check site settings and block features like JavaScript, images, sound or notifications in
            this Profile. Only you can grant site access.
          </p>
          {item.siteRulesAccess && (
            <p>
              {item.siteRuleCount === 1 ? '1 saved rule.' : (item.siteRuleCount ?? 0) + ' saved rules.'}{' '}
              Turning this off removes this extension’s rules.
            </p>
          )}
        </div>
      )}
      {item.bookmarksAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow access to bookmarks"
            value={item.bookmarksAccess}
            disabled={props.busy || (!!item.disabled && !item.bookmarksAccess)}
            toggle={() => run(item.bookmarksAccess ? 'revokeBookmarks' : 'grantBookmarks', item.id)}
          >
            Allow access to bookmarks
          </ExtensionSwitch>
          <p>
            Read bookmark titles, addresses and folders in this Profile, including imported bookmarks.
            Sidebar pins stay separate.
          </p>
        </div>
      )}
      {item.bookmarksAccess && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow changes to bookmarks"
            value={!!item.bookmarksEdit}
            disabled={props.busy || !!item.disabled}
            toggle={() =>
              run(item.bookmarksEdit ? 'revokeBookmarkEdits' : 'grantBookmarkEdits', item.id)
            }
          >
            Allow changes to bookmarks
          </ExtensionSwitch>
          <p>
            This extension can add, edit, move and permanently delete bookmarks and folders without
            asking each time.
          </p>
        </div>
      )}
      {item.readingListAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow access to Reading List"
            value={item.readingListAccess}
            disabled={props.busy || (!!item.disabled && !item.readingListAccess)}
            toggle={() =>
              run(item.readingListAccess ? 'revokeReadingList' : 'grantReadingList', item.id)
            }
          >
            Allow access to Reading List
          </ExtensionSwitch>
          <p>
            Read saved titles, addresses, read status and dates in this Profile, including entries copied
            from Arc.
          </p>
        </div>
      )}
      {item.readingListAccess && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow changes to Reading List"
            value={!!item.readingListEdit}
            disabled={props.busy || !!item.disabled}
            toggle={() =>
              run(item.readingListEdit ? 'revokeReadingEdits' : 'grantReadingEdits', item.id)
            }
          >
            Allow changes to Reading List
          </ExtensionSwitch>
          <p>
            This extension can add, edit and permanently delete saved pages in this Profile without
            asking each time.
          </p>
        </div>
      )}
      {item.sessionsAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow access to recently closed tabs"
            value={item.sessionsAccess}
            disabled={props.busy || (!!item.disabled && !item.sessionsAccess)}
            toggle={() => run(item.sessionsAccess ? 'revokeSessions' : 'grantSessions', item.id)}
          >
            Allow access to recently closed tabs
          </ExtensionSwitch>
          <p>
            List and reopen up to 25 recent web tabs from this Profile’s Archive, including imported
            tabs. Restoring a split opens all its panes. Page titles and addresses require tab or site
            access.
          </p>
        </div>
      )}
      {item.notificationAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow notifications"
            value={item.notificationAccess}
            disabled={props.busy || !!item.disabled}
            toggle={() =>
              run(item.notificationAccess ? 'revokeNotifications' : 'grantNotifications', item.id)
            }
          >
            Allow notifications
          </ExtensionSwitch>
          <p>
            Show desktop notifications from this extension. Turning this off also closes its current
            notifications in this Profile.
          </p>
        </div>
      )}
      {item.topSitesAccess !== undefined && (
        <div className="ex-detail-section">
          <ExtensionSwitch
            label="Allow access to most visited sites"
            value={item.topSitesAccess}
            disabled={props.busy || (!!item.disabled && !item.topSitesAccess)}
            toggle={() => run(item.topSitesAccess ? 'revokeTopSites' : 'grantTopSites', item.id)}
          >
            Allow access to most visited sites
          </ExtensionSwitch>
          <p>
            Read titles and addresses for up to 10 pages you visit frequently in this Profile. The list
            can include imported visits from the last 90 days.
          </p>
        </div>
      )}
      <Info label="Site access">
        {item.hosts?.length ? (
          <>
            <p>This extension requests access to the following sites.</p>
            <ul>
              {item.hosts.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </>
        ) : (
          'No host permissions requested'
        )}
      </Info>
      <button className="ex-detail-link" onClick={() => go('sitePermissions')}>
        Site permissions
        <ChevronRight size={17} />
      </button>
      <div className="ex-detail-section">
        <ExtensionSwitch
          label="Pin to toolbar"
          value={pinned}
          toggle={() => pinExtension(profile.id, item.id)}
        >
          Pin to toolbar
        </ExtensionSwitch>
      </div>
      {!item.disabled && item.popup && <Link action={() => run('open', item.id)}>Open extension</Link>}
      {!item.disabled && item.options && (
        <Link
          section="Extension options"
          target={props.optionsTarget}
          action={() => run('options', item.id)}
        >
          <span>Extension options</span>
        </Link>
      )}
      {(item.action || !!item.commands?.length) && !item.disabled && (
        <button className="ex-detail-link" onClick={() => go('shortcuts')}>
          Keyboard shortcuts
          <Settings size={16} />
        </button>
      )}
      {!item.unpacked && (
        <Link action={() => openURL('https://chromewebstore.google.com/detail/' + item.id)}>
          View in Chrome Web Store
        </Link>
      )}
      <Info label="Source">
        {item.unpacked ? (
          <>
            Unpacked extension
            <br />
            <button className="ws-link" onClick={() => run('reveal', item.id)}>
              {item.path}
            </button>
          </>
        ) : (
          'Chrome Web Store'
        )}
      </Info>
      <button className="ex-detail-link" onClick={() => remove(item)}>
        Remove extension
      </button>
    </section>
  )
}
