import { useEffect, useState } from 'react'
import { Settings } from 'lucide-react'
import { littleShortcut, shortcutText } from '../../shared/commands'
import {
  suggestedSwitches,
  switchChanges,
  type ArcSettingsPreview,
  type ArcSwitch,
} from '../../shared/arcPreferences'
import { dismiss, get, isMac, notifyError, request, toast, useUI } from '../store'
import { CheckBox, Modal } from '../common/Controls'

export function useSettingLabels(preview: Omit<ArcSettingsPreview, 'ticket'>, reviewedKey?: string) {
  const key = useUI((s) => reviewedKey || littleShortcut(s.data.settings.shortcuts, isMac()))
  const labels: Record<ArcSwitch, [string, string?]> = {
    peek: ['Peek at links to other sites', 'From Favorites and Pinned Tabs'],
    shiftPeek: [
      'Shift-click to open Peek',
      preview.inferredShift ? 'Estimated from an older setting. Check before importing.' : undefined,
    ],
    optionLittle: [isMac() ? '⌥⌘-click for Little Arc' : 'Ctrl-Alt-click for Little Arc'],
    globalLittle: [
      'Little Arc shortcut',
      preview.values.globalLittle
        ? key
          ? 'Use ' + shortcutText(key, isMac()) + ' in any app.'
          : 'Assign a shortcut in Settings first.'
        : undefined,
    ],
    tidyTabs: ['Tidy Tabs', 'Organize Today Tabs on this device.'],
    tidyTitles: [
      'Tidy Tab Titles',
      preview.values.tidyTitles ? 'Rename tabs when you pin them.' : undefined,
    ],
    offerGitHubFolder: [
      'Suggest GitHub Live Folders',
      preview.values.offerGitHubFolder
        ? 'Offer to set up a Live Folder after you create a pull request. You choose whether to connect.'
        : 'Keep suggestions off. Existing Live Folders keep their settings.',
    ],
    saveCaptureToLibrary: [
      'Save Captures to Library',
      preview.values.saveCaptureToLibrary
        ? 'Keep the finished image and its web address in its Profile on this Mac. Excludes Incognito and Portrait Mode.'
        : undefined,
    ],
    pictureOnAppSwitch: [
      'Picture in Picture over other apps',
      preview.values.pictureOnAppSwitch
        ? 'A playing video can appear when its window is fully covered or minimized.'
        : undefined,
    ],
    tidyDownloads: [
      'Tidy Downloads',
      preview.values.tidyDownloads ? 'Rename new automatic downloads on disk.' : undefined,
    ],
    hoverCards: [
      '5-Second Previews',
      preview.values.hoverCards ? 'Hovering can contact linked sites before you click.' : undefined,
    ],
    instantLinks: [
      'Instant Links',
      preview.values.instantLinks
        ? 'Shift-Return opens results and may send searches to Bing.'
        : undefined,
    ],
    chatGPT: [
      'ChatGPT in the Command Bar',
      preview.values.chatGPT ? 'Send messages to ChatGPT when you use its shortcut.' : undefined,
    ],
    maxAutoOptIn: [
      'Automatically enable new Max features',
      preview.values.maxAutoOptIn ? 'Future features may contact online services.' : undefined,
    ],
    autoCheckUpdates: [
      'Automatically check for updates',
      preview.values.autoCheckUpdates
        ? 'Arc had automatic updates on. Arc Rebuilt can check GitHub once a day. You choose when to download and install.'
        : 'Stop daily GitHub checks. You can still choose Check for Updates… in the Arc menu.',
    ],
    shareTheme: [
      'Share Space colors with websites',
      preview.values.shareTheme ? 'Websites can read the colors of the current Space.' : undefined,
    ],
  }
  return labels
}

export function SettingsImport({
  file,
  preview,
  choose,
}: {
  file: string
  preview: ArcSettingsPreview
  choose: () => void
}) {
  const current = useUI((s) => s.data.settings)
  const changes = switchChanges(current, preview.values)
  const [selection, select] = useState(() => suggestedSwitches(current, preview))
  const [pending, wait] = useState(false)
  const selected = changes.filter((key) => selection.includes(key))
  const same = Object.keys(preview.values).length - changes.length
  const labels = useSettingLabels(preview)
  const active = () => {
    const panel = get().panel
    return panel?.kind === 'importPreview' && panel.preferences?.ticket === preview.ticket
  }
  useEffect(
    () => () => {
      void request('cancelSettingsImport', preview.ticket).catch(() => {})
    },
    [preview.ticket],
  )
  async function apply() {
    if (!selected.length || pending) return
    wait(true)
    try {
      const count = await request('importSettings', { ticket: preview.ticket, selected })
      if (active()) dismiss()
      toast(
        count === 1
          ? 'Imported 1 setting'
          : count
            ? 'Imported ' + count + ' settings'
            : 'Your settings already match',
      )
    } catch (e) {
      if (active()) {
        wait(false)
        notifyError(e)
      }
    }
  }
  return (
    <Modal label="Import Settings" className="import preferences-import">
      <Settings size={30} />
      <h2>Import Arc settings</h2>
      <div className="row source-label">
        <b className="truncate">{file}</b>
        {same > 0 && <span>{same} unchanged</span>}
      </div>
      {changes.length ? (
        <>
          <p>Choose which changes to apply across your Profiles.</p>
          <div className="import-summary">
            {changes.map((key) => {
              const [label, help] = labels[key]
              const on = preview.values[key]
              return (
                <div key={key} className="import-summary-row">
                  <CheckBox
                    label={
                      <span className="import-name">
                        {label}
                        {help && <small>{help}</small>}
                      </span>
                    }
                    disabled={
                      key === 'globalLittle' && on && !littleShortcut(current.shortcuts, isMac())
                    }
                    checked={selected.includes(key)}
                    onChange={(checked) => {
                      if (!pending)
                        select(checked ? [...selected, key] : selected.filter((k) => k !== key))
                    }}
                  />
                  <small>
                    {on ? 'Off' : 'On'} <span aria-hidden>→</span> <b>{on ? 'On' : 'Off'}</b>
                  </small>
                </div>
              )
            })}
          </div>
          <p className="import-tip">
            Only the checked settings will change. Arc Rebuilt uses its own versions of Max features.
          </p>
        </>
      ) : (
        <p>
          {same
            ? 'All supported settings in this file already match.'
            : 'This file has no saved Peek, Little Arc or Max switches that Arc Rebuilt can import.'}
        </p>
      )}
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        {changes.length ? (
          <button
            className="primary"
            disabled={!selected.length || pending}
            onClick={() => void apply()}
          >
            Import {selected.length || ''} {selected.length === 1 ? 'Setting' : 'Settings'}
          </button>
        ) : (
          <button className="primary" onClick={choose}>
            Choose Another File…
          </button>
        )}
      </div>
    </Modal>
  )
}
