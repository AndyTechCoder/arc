import { useEffect, useState } from 'react'
import { keyFor, shortcutText } from '../../shared/commands'
import { languageName, languages, targetLanguage, resetTranslationRules } from '../../shared/languages'
import { current, patchWorkspace, isMac, notifyError, request, toast, useUI } from '../store'
import { Toggle } from '../common/Controls'
import { settings } from '../browser/actions'
import { exportFile } from '../setup/Import'
import { Card, Choice, preference, Row, Sheet, useSheetClose } from './Fields'

function LanguageSheet({ id }: { id?: string }) {
  const prefs = useUI((s) => s.data.settings)
  const profile = useUI((s) => (id ? s.data.profiles.find((p) => p.id === id) : current(s).profile))
  const [bytes, setBytes] = useState(0)
  const close = useSheetClose(() => settings('Advanced'))
  useEffect(() => {
    void request('translationStorage', {}).then(setBytes, notifyError)
  }, [])
  useEffect(() => {
    if (!profile) settings('Advanced')
  }, [profile])
  if (!profile) return null
  return (
    <Sheet title="Language Settings" close={close} width={520}>
      <Card>
        <Row
          label="Translate pages to"
          help={
            profile.name +
            ' · On first use, Arc downloads language packs from Mozilla. Translation runs on this device.'
          }
        >
          <Choice
            label="Translate pages to"
            value={profile.translation?.target ?? prefs.translateTarget}
            onChange={(value) =>
              patchWorkspace((d) => {
                const p = d.profiles.find((p) => p.id === profile.id)
                if (p) (p.translation ??= {}).target = value
              })
            }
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
        {bytes > 0 && (
          <Row label="Language packs" help={Math.ceil(bytes / 1_000_000) + ' MB stored on this device.'}>
            <button
              className="pref-button"
              onClick={() =>
                void request('translationStorage', { clear: true }).then(setBytes, notifyError)
              }
            >
              Remove Downloads
            </button>
          </Row>
        )}
      </Card>
      <div className="actions">
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Sheet>
  )
}

const marks = {
  sounds: (
    <>
      <path
        fill="currentColor"
        d="M2 6h1.9l3.2-2.8q1.1-.8 1.1.6v8.4q0 1.43-1.1.6L3.9 10H2Q1 10 1 9V7q0-1 1-1Z"
      />
      <path d="M10.6 5.75q1.6 2.3 0 4.5m2.05-6.12q2.55 3.84 0 7.7" />
    </>
  ),
  haptics: (
    <>
      <path d="M3.7 6.8A2.9 2.9 0 1 1 8.2 4" />
      <path
        fill="currentColor"
        stroke="none"
        d="M4.4 5q-.4-1.5.7-1.6.63-.1 1 .84l1.49 3.6.58-.22q-.82-2.13.23-2.26.89-.12 1.24 1.7l.46-.13q-.33-1.65.5-1.65.7 0 1 1.25l.48-.15q-.21-1.1.61-.94.94.12 1.8 4.25.53 3.42-3.18 4.47-2.4.66-4.2-1.33L3.83 9.5q-.76-1 .04-1.5.59-.46 2.44 1.24Z"
      />
    </>
  ),
  restoreTabs: (
    <>
      <rect x="1.3" y="3" width="13.35" height="10" rx="1.65" />
      <path d="M3.2 5.05h.1m2 0h.1m2 0h.1" />
    </>
  ),
  dragFromTop: (
    <>
      <rect x="1.35" y="2.95" width="13.3" height="10.1" rx="1.5" />
      <rect x="1.62" y="3.35" width="12.75" height="3.4" fill="currentColor" stroke="none" />
    </>
  ),
  fullURL: (
    <>
      <rect x="1.95" y="4.25" width="12.1" height="7.5" rx="1.45" />
      <path d="M5.2 8h.1M8 8h.1m2.7 0h.1" strokeWidth="1.75" />
    </>
  ),
  sharedQuotes: (
    <g fill="currentColor" stroke="none">
      {[1.2, 8.4].map((x) => (
        <path
          key={x}
          transform={'translate(' + x + ' 0)'}
          d="M.04 9.3Q-.1 4.8 4.3 3.8l.26.68q-2.35.72-2.75 2.69Q5.9 5.67 6 9.49a2.91 2.91 0 0 1-5.96-.19Z"
        />
      ))}
    </g>
  ),
  pictureInPicture: (
    <>
      <rect x="3" y="3" width="10" height="10" rx="1.4" />
      <path d="m6.2 5.4 4.48 2.6-4.48 2.6Z" stroke="none" fill="currentColor" />
    </>
  ),
  shareTheme: (
    <path
      fill="currentColor"
      stroke="none"
      fillRule="evenodd"
      d="M.8 8C.8 1 14.6-.4 15 5.9c.1 2.7-2.88 2-3.33 3-.54 1.21.8 1.5.8 2.64 0 3.87-11.67 3.07-11.67-3.54ZM3 8a.89.89 0 1 0 1.78 0A.89.89 0 1 0 3 8Zm2-2.7a.95.95 0 1 0 1.9 0A.95.95 0 1 0 5 5.3Zm3.1-.8a.94.94 0 1 0 1.88 0 .94.94 0 1 0-1.88 0Zm3 .9a.88.88 0 1 0 1.76 0 .88.88 0 1 0-1.76 0ZM6.2 10.6a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0Z"
    />
  ),
  boosts: (
    <path
      fill="currentColor"
      stroke="none"
      fillRule="evenodd"
      d="M6 4q-1.2-1.4 1.66-3.3l4.65 4.7-1.8 2.2.53.57L13.5 6q2.19 1.5.75 2.8l-3.02 3.1-6-6.04ZM3.97 6.53l6.16 6.08q-1.4 2.55-3.44.35L5.35 15A2.34 2.34 0 0 1 2 11.7l2.36-1.47q-2.87-2.06-.39-3.7Zm-.74 6.15a.76.76 0 1 0 1.52 0 .76.76 0 1 0-1.52 0Z"
    />
  ),
}
function Item({ name, label, help }: { name: keyof typeof marks; label: string; help?: string }) {
  const value = useUI((s) => s.data.settings[name])
  return (
    <div className="pref-field">
      <span className="pref-tile" aria-hidden>
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.06"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {marks[name]}
        </svg>
      </span>
      <span className="pref-name">
        {label}
        {help && <small>{help}</small>}
      </span>
      <Toggle label={label} checked={value} onChange={(v) => preference(name, v)} />
    </div>
  )
}

export function Advanced() {
  const s = useUI()
  const shortcut = keyFor('quote', s.data.settings.shortcuts, isMac())
  const keys = !isMac() && shortcut.includes('Mod+Ctrl+') ? '' : shortcutText(shortcut, isMac())
  return (
    <>
      <Card>
        <Item label="Play Arc sound effects" name="sounds" />
        {isMac() && <Item label="Haptic feedback when reordering tabs" name="haptics" />}
      </Card>
      <Card>
        <Item label="When opening Arc, restore windows from previous session" name="restoreTabs" />
        <Item label="Allow window dragging from the top of webpages" name="dragFromTop" />
        <Item label="Show full URL when Toolbar is enabled" name="fullURL" />
        <Item
          label="Enable Shared Quotes when highlighting text."
          name="sharedQuotes"
          help={
            keys
              ? 'If disabled, you can still copy URL as a quote using ' + keys + '.'
              : 'If disabled, you can still use Copy URL as Quote in the Command Bar.'
          }
        />
      </Card>
      <Card>
        <Item label="Enable Picture in Picture when you leave a video tab" name="pictureInPicture" />
        <Item label="Allow websites to get your theme data" name="shareTheme" />
        <Item label="Enable Boosts on websites you visit" name="boosts" />
      </Card>
      <div className="advanced-actions">
        <button
          className="pref-button"
          onClick={() => void request('command', { id: 'browserSettings' })}
        >
          More Settings…
        </button>
        <button
          className="pref-button"
          onClick={() => {
            patchWorkspace((data) => {
              data.settings.translateNeverHosts = []
              for (const p of data.profiles) resetTranslationRules(p)
            })
            toast('Translation prompts reset')
          }}
        >
          Reset Translated-site Prompts
        </button>
        <button className="pref-button" onClick={() => void exportFile('markdown')}>
          Export Data
        </button>
      </div>
      {s.settingsSection.split('/')[1] === 'Languages' && (
        <LanguageSheet id={s.settingsSection.split('/')[2]} />
      )}
    </>
  )
}
