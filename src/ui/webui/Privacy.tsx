import { useEffect, useState } from 'react'
import { Cookie, LockKeyhole, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react'
import { execute } from '../browser/actions'
import { useExtensions } from '../browser/Utility'
import { patchWorkspace, useUI } from '../store'
import { setBlocking, type BlockingSwitch } from '../../shared/contentBlocking'
import { editProfile, Group, Jump, Row, Setting, Switch, type SectionProps } from './Rows'
import { isRtcPolicy, rtcPolicies, rtcPolicyLabels } from '../../shared/rtcPolicy'
import { CookieLink, ThirdPartyCookies } from './ThirdPartyCookies'
import { SecureDNS } from './SecureDNS'
import { SafetyCheck } from './SafetyCheck'
import { Permissions } from './Permissions'
import { SettingsDialog } from './SettingsDialog'
import { ExtensionIndicator } from './ExtensionIndicator'

function Protection({ name, label, detail }: { name: BlockingSwitch; label: string; detail: string }) {
  const value = useUI((s) => s.data.settings[name])
  return (
    <Switch
      label={label}
      detail={detail}
      value={value}
      change={(next) => patchWorkspace((d) => setBlocking(d.settings, name, next))}
    />
  )
}

function SiteRequests({ profile }: SectionProps) {
  const { items } = useExtensions(profile.id, true, true)
  const dnt = items.find((item) => item.privacyRestrictions?.includes('doNotTrackEnabled'))
  const controller = items.find((item) => item.privacyRestrictions?.includes('hyperlinkAuditingEnabled'))
  const referrers = items.find((item) => item.privacyRestrictions?.includes('referrersEnabled'))
  const routing = items.find((item) => !item.disabled && item.rtcController)
  const rtc = routing?.privacySettings?.webRTCIPHandlingPolicy ?? profile.rtcPolicy
  const [confirming, confirm] = useState(false)
  const sending = !!dnt || profile.doNotTrack === true
  // A change elsewhere must retire the old confirmation, even when
  // the extension later releases the setting while this page is open.
  useEffect(() => {
    if (sending) confirm(false)
  }, [sending])
  const set = (enabled: boolean) => {
    confirm(false)
    editProfile(profile.id, (p) => {
      p.doNotTrack = enabled
    })
  }
  return (
    <>
      <Switch
        label={'Send a "Do Not Track" request with your browsing traffic'}
        icon="settings:forward"
        detail="Sites, including Google, use their discretion when responding to this request"
        enforcedBy={dnt?.name}
        disabled={!!dnt}
        value={sending}
        change={(enabled) => (enabled ? confirm(true) : set(false))}
      />
      <Switch
        label="Send an opt-out request to sites regarding use of your data"
        icon="settings20:front-hand"
        learnMore={{ label: 'Learn more', topic: 'opt_out_request' }}
        detail="The sites you visit, including Google, are responsible for determining how they respond to this request. Depending on the laws in your region, sites may respond by limiting the sale and sharing of your data or its use for personalized ads."
        value={profile.globalPrivacyControl === true}
        change={(on) =>
          editProfile(profile.id, (p) => {
            p.globalPrivacyControl = on
          })
        }
      />
      {(referrers || typeof profile.referrers === 'boolean') && (
        <Switch
          label="Send referrers when visiting websites"
          detail="Sites may need the address of the page you came from. Reload open pages after changing this setting."
          icon="settings:language"
          enforcedBy={referrers?.name}
          disabled={!!referrers}
          value={!referrers && profile.referrers !== false}
          change={(on) =>
            editProfile(profile.id, (p) => {
              p.referrers = on
            })
          }
        />
      )}
      {(controller || typeof profile.hyperlinkAuditing === 'boolean') && (
        <Switch
          label="Allow hyperlink auditing"
          detail="Sites can send a separate request when you follow a link"
          icon="settings20:link"
          enforcedBy={controller?.name}
          value={!controller && profile.hyperlinkAuditing === true}
          disabled={!!controller}
          change={(on) =>
            editProfile(profile.id, (p) => {
              p.hyperlinkAuditing = on
            })
          }
        />
      )}
      {isRtcPolicy(rtc) && (
        <Row
          label="WebRTC IP handling"
          icon="cr:security"
          detail="Limit which network routes new voice and video calls can use. Restricting routes can affect call quality."
        >
          {routing && <ExtensionIndicator label="WebRTC IP handling" name={routing.name} />}
          <select
            aria-label="WebRTC IP handling"
            disabled={!!routing}
            value={rtc}
            onChange={(e) => {
              const policy = e.target.value
              if (isRtcPolicy(policy))
                editProfile(profile.id, (p) => {
                  p.rtcPolicy = policy
                })
            }}
          >
            {rtcPolicies.map((policy) => (
              <option key={policy} value={policy}>
                {rtcPolicyLabels[policy]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {confirming && !sending && (
        <SettingsDialog className="ws-site-confirm" title="Do Not Track" close={() => confirm(false)}>
          <h2>Do Not Track</h2>
          <p>
            This Profile will ask websites not to track you by sending a header with your web requests.
            Each website decides whether to honor the request. Sites can still collect and use your
            browsing data.
          </p>
          <div className="ws-actions">
            <button className="ws-button" onClick={() => confirm(false)}>
              Cancel
            </button>
            <button className="ws-button main" onClick={() => set(true)}>
              Confirm
            </button>
          </div>
        </SettingsDialog>
      )}
    </>
  )
}

function SecureConnections({ profile }: SectionProps) {
  const mode = profile.httpsFirst
  return (
    <>
      <h3>Secure connections</h3>
      <Switch
        label="Always use secure connections"
        detail="Use HTTPS whenever possible and get warned before loading sites that don’t support it"
        value={!!mode}
        change={(on) =>
          editProfile(profile.id, (p) => {
            if (on) p.httpsFirst = 'balanced'
            else delete p.httpsFirst
          })
        }
      />
      {mode ? (
        <div className="ws-radios" role="radiogroup" aria-label="Secure connections">
          {(['balanced', 'strict'] as const).map((value) => (
            <label key={value} className="ws-row">
              <input
                type="radio"
                name="https-first"
                checked={mode === value}
                onChange={() =>
                  editProfile(profile.id, (p) => {
                    p.httpsFirst = value
                  })
                }
              />
              <span className="ws-name">
                {value === 'balanced'
                  ? 'Warns you for insecure public sites'
                  : 'Warns you for insecure public & private sites'}
                {value === 'strict' && (
                  <span className="ws-detail">
                    Private sites might include things like your company’s intranet
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <Switch
          label="See warnings before going to insecure sites in Incognito mode"
          value={!!profile.httpsPrivate}
          change={(on) =>
            editProfile(profile.id, (p) => {
              if (on) p.httpsPrivate = true
              else delete p.httpsPrivate
            })
          }
        />
      )}
    </>
  )
}

export function Privacy(props: SectionProps) {
  const { route, go } = props
  if (route === 'safetyCheck') return <SafetyCheck {...props} />
  if (route === 'cookies')
    return (
      <>
        <ThirdPartyCookies />
        <h3 className="ws-cookie-advanced">Site requests</h3>
        <SiteRequests key={props.profile.id} {...props} />
        <Jump label="See all site data and permissions" action={() => go('content/all')} />
      </>
    )
  if (route === 'privacy')
    return (
      <>
        <Group title="Privacy and security">
          <Jump
            icon={Trash2}
            label="Delete browsing data"
            detail="Delete history, cookies, cache, and more"
            action={() => go('clearBrowserData')}
          />
          <CookieLink {...props} />
          <Jump
            icon={Cookie}
            label="Cookies and site data"
            detail="Review sites with cookies and delete stored data"
            action={() => go('content/all')}
          />
          <Jump
            icon={LockKeyhole}
            label="Security"
            detail="Secure connections, Secure DNS, ad blocking, and tracker protection"
            action={() => go('security')}
          />
          <Jump
            icon={SlidersHorizontal}
            label="Site settings"
            detail="Controls what information sites can use and show (location, camera, notifications, and more)"
            action={() => go('content')}
          />
          <Jump
            label="Safety Check"
            icon="cr:security"
            detail="Review site permissions and security settings"
            action={() => go('safetyCheck')}
          />
        </Group>
        <Group>
          <SiteRequests key={props.profile.id} {...props} />
          <Protection
            label="Block cookie banners"
            name="blockCookieBanners"
            detail="Hide common cookie requests using local filter lists."
          />
          <Jump label="Privacy in Arc Rebuilt" icon={ShieldCheck} action={() => execute('privacy')} />
        </Group>
      </>
    )
  if (route === 'security')
    return (
      <>
        <h3>Protection</h3>
        <Protection
          label="Block common ads"
          name="blockAds"
          detail="To allow ads and trackers on a site, open its Site Control Center."
        />
        <Protection
          label="Block trackers"
          name="blockTrackers"
          detail="Block known tracking requests using local filter lists."
        />
        <Setting
          label="Enable Boosts on websites you visit"
          name="boosts"
          detail="Apply your saved styles and changes when you open matching websites."
        />
        <SecureConnections {...props} />
        <h3>Advanced</h3>
        <SecureDNS />
      </>
    )
  return <Permissions {...props} />
}
