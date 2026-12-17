import { useEffect, useState } from 'react'
import { Advanced } from './Advanced'
import { Max } from './Max'
import { ToolbarGlyph } from './ToolbarGlyph'
import { request, useUI } from '../store'
import { CheckBox, Lights } from '../common/Controls'
import { settings } from '../browser/actions'
import { Card, Choice, Option, preference, Row, Sheet } from './Fields'
import { Account } from './Account'
import { Profiles } from './Profiles'
import { Shortcuts } from './Shortcuts'
import { Links } from './Links'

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

const sections = [
  ['Account', Account],
  ['General', General],
  ['Profiles', Profiles],
  ['Max', Max],
  ['Links', Links],
  ['Shortcuts', Shortcuts],
  ['Icon', Icon],
  ['Advanced', Advanced],
] as const

export function Settings() {
  const section = useUI((s) => s.settingsSection)
  const name = useUI((s) => s.data.settings.accountName)
  const display = name.split(' ')[0] || 'Account'
  const [selected, Pane] = sections.find(([id]) => id === section.split('/')[0]) ?? sections[0]
  useEffect(() => {
    void request('setTitle', selected === 'Account' ? display : selected)
  }, [selected, display])
  return (
    <section className="settings-window">
      <header>
        <Lights />
        {selected === 'Account' ? display : selected}
      </header>
      <div role="tablist" aria-label="Settings">
        {sections.map(([id], i) => (
          <button
            role="tab"
            aria-selected={selected === id}
            key={id}
            id={'pref-' + id}
            tabIndex={selected === id ? 0 : -1}
            aria-controls="pref-pane"
            onKeyDown={(e) => {
              if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
              const n = sections.length
              const next = (
                { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<
                  string,
                  number
                >
              )[e.key]
              if (!Number.isInteger(next)) return
              e.preventDefault()
              const to = sections[next][0]
              settings(to)
              document.getElementById('pref-' + to)?.focus()
            }}
            onClick={() => settings(id)}
          >
            <ToolbarGlyph name={id} />
            <span>{id === 'Account' ? display : id}</span>
          </button>
        ))}
      </div>
      <section
        className={'settings-body ' + selected.toLowerCase() + '-settings'}
        key={selected}
        role="tabpanel"
        id="pref-pane"
        aria-labelledby={'pref-' + selected}
        onScroll={(e) => e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollTop > 0)}
      >
        <Pane />
      </section>
    </section>
  )
}
