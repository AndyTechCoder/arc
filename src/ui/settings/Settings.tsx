import { useEffect, useState } from 'react'
import {
  Quote,
  AppWindow,
  AudioLines,
  Vibrate,
  Check,
  ContactRound,
  Keyboard,
  Link2,
  MousePointer2,
  PanelTop,
  PictureInPicture2,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SwatchBook,
  Palette,
  UserRound,
  Zap,
} from 'lucide-react'
import { languageName, languages, targetLanguage } from '../../shared/languages'
import { current, isMac, present, request, useUI } from '../store'
import { CheckBox, Lights, LineEdit } from '../common/Controls'
import { settings } from '../browser/actions'
import { exportFile } from '../setup/Import'
import { Card, Choice, Option, preference, Row, Sheet } from './Fields'
import { Profiles } from './Profiles'
import { Shortcuts } from './Shortcuts'
import { Links } from './Links'

function Account() {
  const s = useUI()
  const name = s.data.settings.accountName
  const [editing, edit] = useState(false)
  const [isDefault, setDefault] = useState(s.defaultBrowser)
  useEffect(() => {
    if (s.focused) void request('defaultBrowser', undefined).then(setDefault)
  }, [s.focused])
  return (
    <>
      <Card className="account-card">
        <div className="account-info">
          <div className="avatar">
            {name === 'Account' ? <UserRound size={33} strokeWidth={2.3} /> : name[0]?.toUpperCase()}
          </div>
          <div>
            {editing ? (
              <LineEdit
                label="Account name"
                value={name === 'Account' ? '' : name}
                save={(v) => {
                  preference('accountName', v.trim().slice(0, 36) || 'Account')
                  edit(false)
                }}
                cancel={() => edit(false)}
              />
            ) : (
              <h2>{name === 'Account' ? 'Local account' : name}</h2>
            )}
            <small>On this device</small>
          </div>
          <i className="spacer" />
          <button className="pref-button" onClick={() => edit(true)}>
            Edit Name…
          </button>
        </div>
      </Card>
      <h3>Account</h3>
      <Card>
        <Row label="Default browser">
          {isDefault ? (
            <span className="pref-selected">
              <Check size={14} />
              Arc Rebuilt
            </span>
          ) : (
            <button className="pref-button" onClick={() => void request('window', 'defaultBrowser')}>
              Make Default
            </button>
          )}
        </Row>
        <Row
          label="Profiles"
          help={
            s.data.profiles.length +
            ' ' +
            (s.data.profiles.length === 1 ? 'Profile' : 'Profiles') +
            ' · ' +
            s.data.spaces.length +
            ' ' +
            (s.data.spaces.length === 1 ? 'Space' : 'Spaces')
          }
        >
          <button className="pref-button" onClick={() => settings('Profiles')}>
            Manage Profiles…
          </button>
        </Row>
      </Card>
      <h3>Sidebar</h3>
      <Card>
        <Row
          label="Import from Another Browser"
          help="Import an Arc sidebar, Markdown export, or bookmarks."
        >
          <button className="pref-button" onClick={() => void request('command', { id: 'import' })}>
            Import…
          </button>
        </Row>
        <Row label="Export Spaces and Tabs">
          <button className="pref-button" onClick={() => void exportFile('markdown')}>
            Export Data…
          </button>
        </Row>
      </Card>
      <p className="pref-note">
        This independent build stores your sidebar locally. It doesn’t connect to an Arc account or sync
        data with The Browser Company.
      </p>
    </>
  )
}

function General() {
  const s = useUI()
  const [previews, show] = useState(false)
  return (
    <>
      <Card>
        <Option label="Warn before quitting" name="warnBeforeQuit" />
        <Option label="Block Cookie Banners" name="blockCookieBanners" />
        <Row label="Appearance">
          <Choice
            label="Appearance"
            value={s.data.settings.appearance}
            onChange={(v) => preference('appearance', v as 'auto' | 'dark' | 'light')}
          >
            <option value="auto">Automatic</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Choice>
        </Row>
      </Card>
      <Card>
        <Row label="Previews">
          <button className="pref-button" onClick={() => show(true)}>
            Previews Settings…
          </button>
        </Row>
        <Row label="Manage your default search engine, Auto-Archive, and downloads in Profile Settings.">
          <button className="pref-button" onClick={() => settings('Profiles')}>
            Profile Settings…
          </button>
        </Row>
      </Card>
      <Card>
        <Option label="Include Favorites in numbered tab shortcuts" name="includeFavorites" />
        <Option label="Animate transitions" name="animations" />
        <Row label="Put inactive tabs to sleep after" help="Playing tabs stay awake.">
          <Choice
            label="Put inactive tabs to sleep after"
            value={s.data.settings.sleepMinutes}
            onChange={(v) => preference('sleepMinutes', Number(v))}
          >
            <option value="0">Never</option>
            {[5, 15, 30, 60, 120, 240].map((n) => (
              <option key={n} value={n}>
                {n < 60 ? n + ' minutes' : n === 60 ? '1 hour' : n / 60 + ' hours'}
              </option>
            ))}
          </Choice>
        </Row>
      </Card>
      {previews && (
        <Sheet title="Show Arc Previews" close={() => show(false)}>
          <CheckBox
            label="Arc Folders"
            checked={s.data.settings.folderPreview}
            onChange={(v) => preference('folderPreview', v)}
          />
          {(
            [
              ['googleCalendarPreview', 'Google Calendar'],
              ['gmailPreview', 'Google Mail'],
              ['outlookCalendarPreview', 'Outlook Calendar'],
              ['outlookMailPreview', 'Outlook Mail'],
              ['recentPreview', 'Recent pages on Linear, Notion, and Figma'],
              ['notionCalendarPreview', 'Notion Calendar'],
            ] as const
          ).map(([key, label]) => (
            <CheckBox
              key={key}
              label={label}
              checked={s.data.settings[key]}
              onChange={(v) => preference(key, v)}
            />
          ))}
          <p className="preview-disclosure">
            Mail and calendar previews read your open tabs in this Profile. Google Mail also checks
            Gmail’s unread feed on hover.
          </p>
          <div className="actions">
            <button className="primary" onClick={() => show(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}

function Max() {
  return (
    <>
      <div className="pref-hero max-hero">
        <i>✿</i>
        <span>Max</span>
        <i>✳</i>
        <i>✿</i>
        <i>✳</i>
      </div>
      <h2>Arc Max</h2>
      <p>
        The Browser Company retired Arc Max on December 3, 2026. Features that relied on that service are
        unavailable here.
      </p>
      <Card>
        <Row
          label="ChatGPT in the Command Bar"
          help="Use Site Search to send a query directly to ChatGPT. You can edit the shortcut under Search Settings."
        >
          <button className="pref-button" onClick={() => settings('Profiles')}>
            Profile Settings…
          </button>
        </Row>
      </Card>
    </>
  )
}

function Icon() {
  const selected = useUI((s) => s.data.settings.icon)
  return (
    <>
      <p>Choose an icon for Arc in your Dock.</p>
      <Card className="icons-list">
        {['The Original Arc', 'Candy', 'Hologram', 'Neon', 'Fluted Glass', 'Schoolbook', 'Colorful'].map(
          (title, i) => (
            <button
              role="radio"
              aria-checked={selected === i}
              className="app-icon-choice"
              key={title}
              onClick={() => preference('icon', i)}
            >
              <i />
              <img width={64} height={64} alt="" src={i ? './icon-' + i + '.png' : './icon.png'} />
              <span>
                {title}
                {selected === i && <small>CURRENT ICON</small>}
              </span>
            </button>
          ),
        )}
      </Card>
    </>
  )
}

function Languages() {
  const settings = useUI((s) => s.data.settings)
  const [bytes, setBytes] = useState(0)
  useEffect(() => {
    void request('translationStorage', {}).then(setBytes)
  }, [])
  return (
    <Card>
      <Row
        label="Translate pages to"
        help="Translation runs on this device. On first use, Arc downloads language packs from Mozilla."
      >
        <Choice
          label="Translate pages to"
          value={settings.translateTarget}
          onChange={(value) => preference('translateTarget', value)}
        >
          <option value="">
            Automatic ({languageName(targetLanguage({ translateTarget: '' }, navigator.language))})
          </option>
          {languages.map((code) => (
            <option key={code} value={code}>
              {languageName(code)}
            </option>
          ))}
        </Choice>
      </Row>
      <Row label="Translation">
        <button
          className="pref-button"
          disabled={!settings.translateNeverHosts.length}
          onClick={() => preference('translateNeverHosts', [])}
        >
          Reset Translated-site Prompts
        </button>
      </Row>
      {bytes > 0 && (
        <Row label="Language packs" help={Math.ceil(bytes / 1_000_000) + ' MB stored on this device.'}>
          <button
            className="pref-button"
            onClick={() => void request('translationStorage', { clear: true }).then(setBytes)}
          >
            Remove Downloads
          </button>
        </Row>
      )}
    </Card>
  )
}
function Advanced() {
  return (
    <>
      <Card>
        <Option label="Play Arc sound effects" icon={AudioLines} color="#fb5055" name="sounds" />
        {isMac() && (
          <Option
            label="Haptic feedback when reordering tabs"
            icon={Vibrate}
            color="#b060de"
            name="haptics"
          />
        )}
      </Card>
      <Card>
        <Option
          label="When opening Arc, restore windows from previous session"
          icon={AppWindow}
          color="#ff8e31"
          name="restoreTabs"
        />
        <Option
          label="Allow window dragging from the top of webpages"
          icon={MousePointer2}
          color="#3c99ff"
          name="dragFromTop"
        />
        <Option
          label="Show full URL when Toolbar is enabled"
          icon={PanelTop}
          color="#8174ed"
          name="fullURL"
        />
        <Option
          label="Enable Shared Quotes when highlighting text"
          name="sharedQuotes"
          icon={Quote}
          color="#7255e8"
        />
        <Option
          label="Automatically enable Developer Mode on localhost"
          icon={Settings2}
          color="#616d7e"
          name="devLocalhost"
        />
      </Card>
      <Card>
        <Option
          label="Enable Picture in Picture when you leave a video tab"
          icon={PictureInPicture2}
          color="#207ce9"
          name="pictureInPicture"
        />
        <Option
          label="Allow websites to get your theme data"
          icon={Palette}
          color="#d44b92"
          name="shareTheme"
        />
        <Option
          label="Block common ads and trackers"
          icon={ShieldCheck}
          color="#2ca684"
          name="blockAds"
        />
        <Option label="Enable Boosts on websites you visit" icon={Zap} color="#f5a300" name="boosts" />
      </Card>
      <Card>
        <Row label="Browser settings">
          <button
            className="pref-button"
            onClick={() => void request('command', { id: 'browserSettings' })}
          >
            More Settings…
          </button>
        </Row>
      </Card>
      <Languages />
      <Card>
        <Option label="Check spelling while typing" icon={Check} color="#1cbd89" name="spellcheck" />
        <Row label="Extensions">
          <button className="pref-button" onClick={() => void request('command', { id: 'extensions' })}>
            Manage Extensions…
          </button>
        </Row>
        <Row label="Privacy">
          <button
            className="pref-button"
            onClick={() => present({ kind: 'clearData', profileId: current().profile.id })}
          >
            Clear Browsing Data…
          </button>
        </Row>
        <Row label="Export Data" help="Save all your Spaces and tabs.">
          <button className="pref-button" onClick={() => void exportFile('html')}>
            Bookmarks HTML…
          </button>
          <button className="pref-button" onClick={() => void exportFile('markdown')}>
            Export Data…
          </button>
        </Row>
      </Card>
    </>
  )
}

const sections = [
  ['Account', ContactRound, Account],
  ['General', Settings2, General],
  ['Profiles', UserRound, Profiles],
  ['Max', Sparkles, Max],
  ['Links', Link2, Links],
  ['Shortcuts', Keyboard, Shortcuts],
  ['Icon', SwatchBook, Icon],
  ['Advanced', SlidersHorizontal, Advanced],
] as const

export function Settings() {
  const section = useUI((s) => s.settingsSection)
  const name = useUI((s) => s.data.settings.accountName)
  const [selected, , Pane] = sections.find(([id]) => id === section.split('/')[0]) ?? sections[0]
  useEffect(() => {
    void request('setTitle', selected)
  }, [selected])
  return (
    <section className="settings-window">
      <header>
        <Lights />
        {selected === 'Account' ? name : selected}
      </header>
      <div role="tablist" aria-label="Settings">
        {sections.map(([id, Glyph]) => (
          <button role="tab" aria-selected={selected === id} key={id} onClick={() => settings(id)}>
            <Glyph size={22} strokeWidth={id === 'Account' ? 2.25 : 1.95} />
            <span>{id === 'Account' ? name : id}</span>
          </button>
        ))}
      </div>
      <section
        className={'settings-body ' + selected.toLowerCase() + '-settings'}
        key={selected}
        role="tabpanel"
      >
        <Pane />
      </section>
    </section>
  )
}
