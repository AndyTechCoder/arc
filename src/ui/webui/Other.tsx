import { useEffect, useState, type ReactNode } from 'react'
import { useGraphicsControls } from '../useLaunchSetting'
import { OutboundIcon } from './SettingsIcons'
import { settingsPages } from '../../shared/browserSettings'
import { maxFeatures } from '../../shared/max'
import { appIconFile } from '../../shared/appIcons'
import { CircleUserRound, Ellipsis, ExternalLink, FolderOpen } from 'lucide-react'
import { defaultZoom, setDefaultZoom, zoomLabel, zoomSteps } from '../../shared/pageZoom'
import { sleepDelay } from '../../shared/memorySaver'
import { MemorySaverOptions } from './MemorySaverOptions'
import { PreloadPages } from './PreloadPages'
import { savingPower } from '../../shared/battery'
import { TranslationOptions } from './TranslationRules'
import type { Appearance } from '../../shared/types'
import type { JsonDisplay } from '../../shared/jsonDocument'
import { exportFile } from '../setup/Import'
import { openURL } from '../browser/navigation'
import { execute, settings } from '../browser/actions'
import { preference } from '../settings/Fields'
import { notifyError, request, useUI } from '../store'
import { SearchSuggestions } from './Search'
import { PreferredLanguages } from './PreferredLanguages'
import { fallbackEncoding, fallbackEncodings } from '../../shared/pageDefaults'
import { ActiveSites } from './ActiveSites'
import { FontOptions } from './Fonts'
import { ProfileAvatar } from '../common/ProfileAvatar'
import { editProfile, Group, Jump, Row, Setting, Switch, type SectionProps } from './Rows'

function GraphicsAcceleration() {
  const { state, change, error, saving, pending } = useGraphicsControls()
  return (
    <>
      <Switch
        label="Use graphics acceleration when available"
        value={pending ?? state?.enabled ?? true}
        change={(value) => void change(value)}
        disabled={!state || state.managed || saving}
        detail={state?.managed ? 'Browser launch options control this setting.' : undefined}
      />
      {state && !state.managed && state.active !== state.enabled && (
        <Row
          label="Relaunch to apply this change"
          detail="Graphics settings apply to all Profiles and Incognito."
        >
          <button
            className="ws-button main"
            disabled={saving}
            onClick={() => void request('window', 'applyGraphicsControls').catch(notifyError)}
          >
            Relaunch
          </button>
        </Row>
      )}
      {error && (
        <div role="alert" className="ws-row">
          {error}
        </div>
      )}
    </>
  )
}

function DefaultBrowser() {
  const [isDefault, setDefault] = useState(useUI((s) => s.defaultBrowser))
  const focused = useUI((s) => s.focused)
  useEffect(() => {
    if (focused) void request('defaultBrowser', undefined).then(setDefault, notifyError)
  }, [focused])
  return (
    <Group title="Default browser">
      <Row
        label={
          isDefault ? 'Arc Rebuilt is your default browser' : 'Make Arc Rebuilt your default browser'
        }
      >
        {!isDefault && (
          <button className="ws-button" onClick={() => execute('defaultBrowser')}>
            Make default
          </button>
        )}
      </Row>
    </Group>
  )
}
function SettingsCard({
  section,
  go,
  children,
}: Pick<SectionProps, 'go'> & { section: 'appearance' | 'downloads' | 'help'; children: ReactNode }) {
  const next = `${section}/options` as const
  return (
    <section className="ws-group ws-primary">
      <div className="ws-section-header">
        <h2>{settingsPages[section]}</h2>
        <button
          className="ws-round ws-extra"
          aria-label={settingsPages[next]}
          title={settingsPages[next]}
          onClick={() => go(next)}
        >
          <Ellipsis size={18} />
        </button>
      </div>
      <div className="ws-card">{children}</div>
    </section>
  )
}

function About({ go }: SectionProps) {
  const icon = useUI((s) => s.data.settings.icon)
  const animate = useUI((s) => s.data.settings.animations)
  const version = useUI((s) => s.version)
  const chromium = useUI((s) => s.chromium)
  const [arch, setArch] = useState('')
  useEffect(() => {
    let active = true
    void request('browserInfo', undefined).then((info) => {
      if (active) setArch(info.architecture)
    }, notifyError)
    return () => {
      active = false
    }
  }, [])
  return (
    <>
      <SettingsCard section="help" go={go}>
        <div className="ws-row ws-product">
          <button
            type="button"
            className="ws-product-logo"
            aria-label="Spin the Arc Rebuilt logo"
            onClick={(e) => {
              if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
              const logo = e.currentTarget
              for (const spin of logo.getAnimations()) spin.cancel()
              logo.animate(
                { transform: ['none', 'rotate(-10turn)'] },
                { duration: 500, easing: 'cubic-bezier(1, 0, 0, 1)' },
              )
            }}
          >
            <img
              draggable={false}
              width="68"
              height="64"
              className={icon ? undefined : 'ws-product-mark'}
              src={icon ? appIconFile(icon) : './icon-mark.png'}
              alt=""
            />
          </button>
          Arc Rebuilt
        </div>
        <div className="ws-row ws-version">
          Version {version} · Chromium {chromium}
          {arch && ' (' + arch + ')'}
        </div>
        <Jump label="Get help with Arc Rebuilt" action={() => execute('help')}>
          <OutboundIcon />
        </Jump>
      </SettingsCard>
      <section className="ws-card ws-attribution">
        Arc Rebuilt
        <br />
        An independent browser project. Unaffiliated with The Browser Company.
        <p>
          Arc Rebuilt is made possible by the{' '}
          <button className="ws-link" onClick={() => openURL('https://www.chromium.org/')}>
            Chromium
          </button>{' '}
          open source project and other{' '}
          <button className="ws-link" onClick={() => openURL('arc://credits')}>
            open source software
          </button>
          .
        </p>
      </section>
    </>
  )
}

function AIOptions() {
  const prefs = useUI((s) => s.data.settings)
  const managed = useUI((s) => s.maxDisabledByPolicy)
  return (
    <Group title="AI innovations">
      <Jump
        label="Arc Max"
        action={() => settings('Max')}
        detail={
          managed
            ? 'Disabled by your administrator.'
            : 'Learn how these features work and what data they use.'
        }
      >
        <OutboundIcon />
      </Jump>
      {maxFeatures.map(([key, label]) => (
        <Switch
          key={key}
          label={label}
          disabled={managed}
          value={!managed && prefs[key]}
          change={(enabled) => preference(key, enabled)}
        />
      ))}
    </Group>
  )
}

function Downloads({ profile: p, route, go }: SectionProps) {
  const [folder, setFolder] = useState('')
  const focused = useUI((s) => s.focused)
  const ask = useUI((s) => p.askDownload ?? s.data.settings.askDownload)
  useEffect(() => {
    let active = true
    if (focused)
      void request('downloadPath', p.id).then((path) => {
        if (active) setFolder(path)
      }, notifyError)
    return () => {
      active = false
    }
  }, [p.id, focused])
  const choose = (reset = false) =>
    void request('chooseDownloadPath', { profileId: p.id, reset }).then((path) => {
      if (path) setFolder(path)
    }, notifyError)
  if (route === 'downloads/options')
    return (
      <Group>
        <Jump label="Show in folder" action={() => void request('openDownloads', p.id)}>
          <FolderOpen size={18} />
        </Jump>
        <Jump label="Restore default download location" action={() => choose(true)} />
        <Jump label="Show downloads" action={() => execute('downloads')} />
        <Setting
          name="saveCaptureToLibrary"
          label="Save Captures to Library"
          detail="Keep the finished image and its web address in the current Profile. Applies across Profiles, except in Incognito and Portrait Mode."
        />
      </Group>
    )
  return (
    <SettingsCard section="downloads" go={go}>
      <Row label="Location" detail={folder}>
        <span className="ws-divider" aria-hidden="true" />
        <button className="ws-button" onClick={() => choose()}>
          Change
        </button>
      </Row>
      <Switch
        label="Ask where to save each file before downloading"
        value={ask}
        change={(value) =>
          editProfile(p.id, (q) => {
            q.askDownload = value
          })
        }
      />
    </SettingsCard>
  )
}
function Languages({ profile, go }: SectionProps) {
  const [bytes, size] = useState(0)
  const spellcheck = useUI((s) => profile.spellcheck ?? s.data.settings.spellcheck)
  useEffect(() => {
    void request('translationStorage', {}).then(size, notifyError)
  }, [])
  return (
    <>
      <PreferredLanguages key={profile.id} profile={profile} />
      <Group title="Spell check">
        <Switch
          label="Check for spelling errors when you type text on web pages"
          value={spellcheck}
          change={(value) =>
            editProfile(profile.id, (p) => {
              p.spellcheck = value
            })
          }
        />
        <Jump
          label="Customize spell check"
          detail="Add, remove or import learned words"
          action={() => go('editDictionary')}
        />
      </Group>
      <Group title="Translation">
        <TranslationOptions key={profile.id} profile={profile} />
        {bytes > 0 && (
          <Row
            label="Downloaded language packs"
            detail={Math.ceil(bytes / 1000000) + ' MB on this device'}
          >
            <button
              className="ws-button"
              onClick={() => void request('translationStorage', { clear: true }).then(size, notifyError)}
            >
              Remove downloads
            </button>
          </Row>
        )}
      </Group>
      <Group title="Text encoding">
        <Row
          label="Fallback encoding"
          detail="Used for new tabs when the browser can’t determine the page’s encoding."
        >
          <select
            aria-label="Fallback encoding"
            value={fallbackEncoding(profile.defaultEncoding) ?? ''}
            onChange={(e) => {
              const encoding = fallbackEncoding(e.currentTarget.value)
              editProfile(profile.id, (p) => {
                if (encoding) p.defaultEncoding = encoding
                else delete p.defaultEncoding
              })
            }}
          >
            <option value="">Browser default</option>
            {fallbackEncodings.map((name) => (
              <option key={name} value={name}>
                {name.toUpperCase()}
              </option>
            ))}
          </select>
        </Row>
      </Group>
    </>
  )
}

export function Other(props: SectionProps) {
  const { profile: p, route, go } = props
  const prefs = useUI((s) => s.data.settings)
  const mac = useUI((s) => s.platform === 'darwin')
  const saving = useUI(savingPower)
  switch (route) {
    case '':
      return (
        <>
          <Group title={settingsPages['']}>
            <Jump
              label={p.name}
              avatar={<ProfileAvatar profile={p} size={40} />}
              icon={CircleUserRound}
              action={() => go('manageProfile')}
            />
            <Jump label={settingsPages.googleServices} action={() => go('googleServices')} />
            <Jump label={settingsPages.manageProfile} action={() => go('manageProfile')} />
            <Jump label={settingsPages.importData} action={() => go('importData')} />
          </Group>
          <Group title="Arc">
            <Jump label="Bookmark manager" action={() => openURL('arc://bookmarks')}>
              <ExternalLink size={17} />
            </Jump>
            <Jump label="Export bookmarks as HTML" action={() => void exportFile('html')} />
            <Jump label="Privacy and security" action={() => go('privacy')} />
            <Jump label="On startup" action={() => go('onStartup')} />
            <Jump label="Space and Sidebar settings" action={() => settings('General')}>
              <ExternalLink size={17} />
            </Jump>
            <Jump label="Keyboard shortcuts" action={() => settings('Shortcuts')}>
              <ExternalLink size={17} />
            </Jump>
            <Jump label="Advanced settings" action={() => settings('Advanced')}>
              <ExternalLink size={17} />
            </Jump>
          </Group>
        </>
      )
    case 'googleServices':
      return (
        <Group>
          <SearchSuggestions profile={p} googleServices />
        </Group>
      )
    case 'ai':
      return <AIOptions />
    case 'appearance/options':
      return (
        <Group>
          <Row label="Mode">
            <select
              aria-label="Mode"
              value={prefs.appearance}
              onChange={(e) => preference('appearance', e.target.value as Appearance)}
            >
              <option value="auto">Device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Row>
          <Jump label="Customize the current Space" action={() => execute('theme')} />
          <Row label="Side panel position">
            <select
              aria-label="Side panel position"
              value={p.sidePanelRight === false ? 'left' : 'right'}
              onChange={(e) => {
                const right = e.currentTarget.value === 'right'
                editProfile(p.id, (profile) => {
                  profile.sidePanelRight = right
                })
              }}
            >
              <option value="left">Left</option>
              <option value="right">Right</option>
            </select>
          </Row>
          <Setting label="Show full URL when Toolbar is enabled" name="fullURL" />
          <Setting label="Allow websites to get your theme data" name="shareTheme" />
          <Jump label="Zoom levels" action={() => go('content/zoomLevels')} />
          <Jump label="App icon" action={() => settings('Icon')} />
        </Group>
      )
    case 'appearance': {
      const base = defaultZoom(p)
      const steps = zoomSteps.includes(base) ? zoomSteps : [...zoomSteps, base].sort((a, b) => a - b)
      return (
        <SettingsCard section="appearance" go={go}>
          <FontOptions {...props} />
          <Row label="Page zoom">
            <select
              aria-label="Page zoom"
              value={base}
              onChange={(e) => {
                const factor = Number(e.currentTarget.value)
                editProfile(p.id, (q) => setDefaultZoom(q, factor))
              }}
            >
              {steps.map((factor) => (
                <option key={factor} value={factor}>
                  {zoomLabel(factor)}
                </option>
              ))}
            </select>
          </Row>
          <Switch
            label="Pressing Tab on a webpage highlights links, as well as form fields"
            value={p.tabsToLinks !== false}
            change={(enabled) =>
              editProfile(p.id, (profile) => {
                profile.tabsToLinks = enabled
              })
            }
          />
          <Setting
            label={
              mac ? 'Show warning before quitting with ⌘Q' : 'Show warning before quitting with Ctrl+Q'
            }
            name="warnBeforeQuit"
          />
          <Switch
            label="Allow split view drag-and-drop on left, right, or bottom edge of window"
            value={p.splitViewDragAndDrop !== false}
            change={(enabled) =>
              editProfile(p.id, (profile) => {
                profile.splitViewDragAndDrop = enabled
              })
            }
          />
        </SettingsCard>
      )
    }
    case 'performance':
      return (
        <>
          <Group title="General">
            <Setting
              label="Performance issue alerts"
              name="performanceAlerts"
              learnMore={{
                label: 'Learn more about performance issue alerts',
                topic: 'performance_personalization',
              }}
              detail="Get notifications that suggest ways to improve detected performance issues."
            />
            <Setting
              label="Inactive tabs appearance"
              name="inactiveTabAppearance"
              learnMore={{
                label: 'Learn more about inactive tabs',
                topic: 'performance_personalization',
              }}
              detail="A dotted circle appears around site icons."
            />
            <ActiveSites profile={p} />
          </Group>
          <Group title="Memory">
            <MemorySaverOptions />
            <Setting
              label="Pause busy background tabs"
              name="freezeBackgroundTabs"
              detail="With Memory Saver on, pause tabs that keep using a lot of CPU. Open a tab to resume it."
            />
            <Jump label="Task manager" action={() => execute('taskManager')} />
          </Group>
          <Group title="Power">
            <Setting
              label="Energy Saver"
              name="energySaver"
              detail={
                (saving ? 'Battery Saver Mode is active. ' : '') +
                'Reduce background activity and some visual effects to extend battery life.' +
                (sleepDelay(prefs) > 5
                  ? ' With Memory Saver on, eligible tabs sleep after 5 minutes.'
                  : '')
              }
            />
            {prefs.energySaver && (
              <div className="ws-shortcut-keys" role="radiogroup" aria-label="Energy Saver">
                {[false, true].map((unplugged) => (
                  <label className="ws-row" key={String(unplugged)}>
                    <input
                      type="radio"
                      name="battery"
                      checked={!!prefs.saveWhenUnplugged === unplugged}
                      onChange={() => preference('saveWhenUnplugged', unplugged)}
                    />
                    {unplugged
                      ? 'Turn on when my computer is unplugged'
                      : 'Turn on only when my battery is at 20% or lower'}
                  </label>
                ))}
              </div>
            )}
          </Group>
          <PreloadPages profile={p} />
        </>
      )
    case 'defaultBrowser':
      return <DefaultBrowser />
    case 'onStartup':
      return (
        <Group>
          <Setting label="When opening Arc, restore windows from previous session" name="restoreTabs" />
          <Setting label="Warn before quitting" name="warnBeforeQuit" />
          <Setting label="Warn before moving tabs between Profiles" name="warnBeforeProfileMove" />
        </Group>
      )
    case 'accessibility':
      return (
        <>
          <Group title="Accessibility">
            {mac && (
              <Jump
                label="Caption preferences"
                detail="Customize caption size and style in System Settings. Some apps and sites also use this setting."
                action={() => void request('systemAccessibility', 'captions').catch(notifyError)}
              >
                <ExternalLink size={17} />
              </Jump>
            )}
            <Switch
              label="Show a quick highlight on the focused object"
              value={!!p.focusHighlight}
              change={(enabled) =>
                editProfile(p.id, (q) => {
                  q.focusHighlight = enabled
                })
              }
            />
            <Switch
              label="Navigate pages with a text cursor"
              detail="To turn caret browsing on or off, use the shortcut F7"
              value={!!p.caretBrowsing}
              change={(enabled) =>
                editProfile(p.id, (q) => {
                  q.caretBrowsing = enabled
                })
              }
            />
            {mac && (
              <Jump
                label="Swipe between pages"
                detail="Select the More Gestures tab, then turn on Swipe between pages to navigate back and forward"
                action={() => void request('systemAccessibility', 'trackpad').catch(notifyError)}
              >
                <ExternalLink size={17} />
              </Jump>
            )}
            <Setting
              label="Copied to clipboard confirmations"
              detail="Shows a confirmation when you copy links, images, or videos"
              name="clipboardConfirmations"
            />
            <Jump
              label="Add accessibility features"
              detail="Open Chrome Web Store"
              action={() =>
                openURL('https://chromewebstore.google.com/collection/3p_accessibility_extensions')
              }
            >
              <ExternalLink size={17} />
            </Jump>
            <Jump label="On startup" action={() => go('onStartup')} />
            <Setting label="Animate transitions" name="animations" />
            <Setting label="Include Favorites in numbered tab shortcuts" name="includeFavorites" />
            <Setting label="Play Arc sound effects" name="sounds" />
            <Jump label="Customize keyboard shortcuts" action={() => settings('Shortcuts')} />
          </Group>
        </>
      )
    case 'system':
      return (
        <Group title="System">
          <GraphicsAcceleration />
          <Switch
            label="Allow sites to use WebGL"
            detail="Applies to new tabs in this Profile. Some maps and 3D views need WebGL."
            value={p.disableWebGL !== true}
            change={(enabled) =>
              editProfile(p.id, (profile) => {
                if (enabled) delete profile.disableWebGL
                else profile.disableWebGL = true
              })
            }
          />
          <Setting label="Allow window dragging from the top of webpages" name="dragFromTop" />
          {mac && (
            <Setting
              label="Offer Paste and Go"
              name="offerPasteAndGo"
              detail="Ask macOS if you copied a link when you open the Command Bar or hold ⌘ over New Tab. Choose Paste and Go to open the link."
            />
          )}
          <Setting
            label="Suggest GitHub Live Folders"
            name="offerGitHubFolder"
            detail="Offer to set up a Live Folder after you create a pull request. Existing folders keep their settings."
          />
          <Setting label="Automatically enable Developer Mode on localhost" name="devLocalhost" />
          <Row label="JSON Formatter in Developer Mode">
            <select
              aria-label="JSON Formatter in Developer Mode"
              value={p.jsonDisplay ?? 'device'}
              onChange={(e) => {
                const mode = e.currentTarget.value as JsonDisplay
                editProfile(p.id, (q) => {
                  q.jsonDisplay = mode
                })
              }}
            >
              <option value="device">Device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="off">Off</option>
            </select>
          </Row>
          <Setting
            label="Enable Picture in Picture when you leave a video tab"
            name="pictureInPicture"
          />
          <Setting
            label="Use Picture in Picture over other apps"
            detail="Keep a playing video in view when you hide, cover or minimize its window."
            name="pictureOnAppSwitch"
            disabled={!prefs.pictureInPicture}
          />
          <Jump label="Show Arc data folder" action={() => execute('revealData')} />
        </Group>
      )
    case 'downloads/options':
    case 'downloads':
      return <Downloads {...props} />
    case 'languages':
      return <Languages {...props} />
    case 'reset':
      return (
        <Group title="Reset settings">
          <Jump
            label="Restore settings to their original defaults"
            action={() => go('resetProfileSettings')}
          />
        </Group>
      )
    case 'help':
      return <About {...props} />
    case 'help/options':
      return (
        <Group>
          <Row label="Updates">
            <button className="ws-button" onClick={() => execute('checkUpdates')}>
              Check for updates
            </button>
          </Row>
          <Jump label="About this build" action={() => execute('about')} />
          <Jump label="Version information" action={() => openURL('arc://version')} />
          <Jump label="Open source software" action={() => openURL('arc://credits')} />
          <Jump label="Arc URLs" action={() => openURL('arc://chrome-urls')} />
          <Jump label="Report an issue" action={() => execute('contact')}>
            <ExternalLink size={17} />
          </Jump>
          <Jump label="Privacy" action={() => execute('privacy')}>
            <ExternalLink size={17} />
          </Jump>
        </Group>
      )
    default:
      return null
  }
}
