import { useState } from 'react'
import { settingsPages } from '../../shared/browserSettings'
import type { Profile } from '../../shared/types'
import { execute } from '../browser/actions'
import { SettingsDialog } from './SettingsDialog'
import { useBookmarks } from './useBookmarks'

export function ImportData({ profile, close }: { profile: Profile; close: () => void }) {
  const [source, choose] = useState('bookmarks')
  const [checked, check] = useState(true)
  const [summary, complete] = useState('')
  const bookmarks = source === 'bookmarks'
  const { data, busy, message, setMessage, failure, perform } = useBookmarks(profile.id, bookmarks)
  const undo = message?.undo
  async function run() {
    if (busy) return
    if (!bookmarks) {
      close()
      execute(source === 'arc' ? 'switchArc' : 'import')
      return
    }
    if (!data || !checked) return
    setMessage(undefined)
    const result = await perform({ kind: 'import', revision: data.revision })
    if (result?.imported === undefined) return
    const count = result.imported
    complete(
      'Imported ' +
        count +
        (count === 1 ? ' bookmark' : ' bookmarks') +
        ' into ' +
        profile.name +
        '.' +
        (result.skipped
          ? ' Skipped ' +
            result.skipped +
            (result.skipped === 1 ? ' unsupported link.' : ' unsupported links.')
          : ''),
    )
  }
  return (
    <SettingsDialog
      className="ws-site-confirm ws-import"
      title={settingsPages.importData}
      close={() => {
        if (!busy) close()
      }}
    >
      <h2>{settingsPages.importData}</h2>
      {summary ? (
        <>
          <p role="status">{summary}</p>
          {undo === undefined && message && <p role="alert">{message.text}</p>}
          <div className="ws-actions">
            {undo !== undefined && (
              <button
                className="ws-button"
                disabled={busy}
                onClick={async () => {
                  if (await perform({ kind: 'undo', revision: undo })) complete('')
                }}
              >
                Undo
              </button>
            )}
            <button autoFocus className="ws-button main" disabled={busy} onClick={close}>
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          <select
            aria-label="Import from"
            data-initial-focus
            value={source}
            disabled={busy}
            onChange={(e) => {
              setMessage(undefined)
              choose(e.currentTarget.value)
            }}
          >
            <option value="bookmarks">Bookmarks HTML File</option>
            <option value="arc">Arc</option>
            <option value="sidebar">Sidebar or history file</option>
          </select>
          {bookmarks ? (
            <>
              <p>Select items to import:</p>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(e) => check(e.currentTarget.checked)}
                />
                Favorites/Bookmarks
              </label>
              {(failure || message) && <p role="alert">{failure || message?.text}</p>}
            </>
          ) : (
            <p>
              {source === 'arc'
                ? 'Review Profiles, Spaces, tabs, history and settings from Arc before importing.'
                : 'Preview an Arc export or import a bookmarks file as pinned tabs. You can also import browsing history.'}
            </p>
          )}
          <div className="ws-actions">
            <button className="ws-button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className="ws-button main"
              disabled={busy || (bookmarks && (!data || !checked || !!failure))}
              onClick={() => void run()}
            >
              {bookmarks ? 'Choose File' : 'Continue'}
            </button>
          </div>
        </>
      )}
    </SettingsDialog>
  )
}
