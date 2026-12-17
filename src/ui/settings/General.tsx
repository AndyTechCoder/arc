import { useRef, useState } from 'react'
import { CheckBox, Toggle } from '../common/Controls'
import { DialogSheet } from '../common/DialogSheet'
import { useUI } from '../store'
import { settings } from '../browser/actions'
import { Card, Option, preference, Row } from './Fields'

const previewOptions = [
  ['folderPreview', 'Arc Folders'],
  ['googleCalendarPreview', 'Google Calendar'],
  ['gmailPreview', 'Google Mail'],
  ['outlookCalendarPreview', 'Outlook Calendar'],
  ['outlookMailPreview', 'Outlook Mail'],
  ['recentPreview', 'Recent pages on Linear, Notion, and Figma'],
  ['notionCalendarPreview', 'Notion Calendar'],
] as const

function PreviewChoices() {
  const prefs = useUI((s) => s.data.settings)
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      <p>
        Hover over an Arc Folder, Pinned tab or Favorite to see recent pages, messages and upcoming
        meetings.
        <button className="preview-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Learn more'}
        </button>
      </p>
      {expanded && (
        <p>
          Recent pages come from this Profile’s History. Mail and calendar previews read the open tabs in
          this Profile. Google Mail also checks Gmail’s unread feed when you hover. Turn off a preview
          here to stop these checks.
        </p>
      )}
      <div className="preview-options">
        {previewOptions.map(([key, label]) => (
          <CheckBox key={key} label={label} checked={prefs[key]} onChange={(v) => preference(key, v)} />
        ))}
      </div>
    </>
  )
}

function GeneralHelp({ previews, close }: { previews: boolean; close: () => void }) {
  const animated = useUI((s) => s.data.settings.animations)
  const leaving = useRef(false)
  const end = () => {
    if (leaving.current) return
    const sheet = document.querySelector('dialog.dialog-sheet:modal')
    if (!animated || !sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return close()
    leaving.current = true
    sheet.classList.add('exiting')
    void Promise.allSettled(sheet.getAnimations().map((a) => a.finished)).then(close)
  }
  return (
    <DialogSheet
      variant={previews ? 'previews' : 'info'}
      title={previews ? 'Show Arc Previews' : 'Automatic update checks'}
      onCancel={end}
      onConfirm={end}
      action="Done"
    >
      {previews ? (
        <PreviewChoices />
      ) : (
        <>
          <p>
            With this on, Arc Rebuilt checks GitHub once a day while a regular window is open. You’ll see
            a message in the sidebar when a new build is available.
          </p>
          <p>
            GitHub sees your IP address. The check skips cookies and sends no browsing history. You
            choose when to download and install a build.
          </p>
        </>
      )}
    </DialogSheet>
  )
}

const updates = 'Automatically check for updates'
export function General() {
  const enabled = useUI((s) => s.data.settings.autoCheckUpdates)
  const [sheet, show] = useState<'previews' | 'info'>()
  return (
    <>
      <Card>
        <div className="pref-field short">
          <span className="pref-name">
            {updates}
            <button
              aria-label="Learn more about automatic update checks"
              className="update-info"
              onClick={() => show('info')}
            >
              <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
                <circle cx="7" cy="7" r="5.95" fill="none" stroke="currentColor" strokeWidth="1.07" />
                <circle cx="6.9" cy="4.1" r=".87" />
                <path
                  stroke="currentColor"
                  strokeWidth="1.04"
                  strokeLinecap="round"
                  fill="none"
                  d="M6 6.6h1.15v3.6M5.84 10.2h2.55"
                />
              </svg>
            </button>
          </span>
          <Toggle
            label={updates}
            checked={enabled}
            onChange={(v) => preference('autoCheckUpdates', v)}
          />
        </div>
        <Option label="Warn before quitting" name="warnBeforeQuit" />
      </Card>
      <Card>
        <Row label="Previews">
          <button className="pref-button" onClick={() => show('previews')}>
            Previews Settings…
          </button>
        </Row>
        <Row label="Manage your default search engine, Auto-Archive, and downloads in Profile Settings.">
          <button className="pref-button" onClick={() => settings('Profiles')}>
            Profile Settings…
          </button>
        </Row>
      </Card>
      {sheet && <GeneralHelp previews={sheet === 'previews'} close={() => show(undefined)} />}
    </>
  )
}
