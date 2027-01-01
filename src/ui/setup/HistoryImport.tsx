import { useEffect, useMemo, useRef, useState } from 'react'
import { reviewNames } from '../../shared/reviewNames'
import { CheckCircle, FolderOpen, History, Star } from 'lucide-react'
import type { HistoryImported, HistoryPreview, HistoryProgress } from '../../shared/historyImport'
import { uid } from '../../shared/workspace'
import { current, dismiss, request, useUI } from '../store'
import { Modal } from '../common/Controls'
import { suggestedTabs } from '../../shared/suggestedTabs'
import { HistorySites } from './HistorySites'

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const count = (amount: number, noun: string) =>
  amount.toLocaleString() + ' ' + noun + (amount === 1 ? '' : 's')
const failure = 'Couldn’t import this file. Choose the History database in a browser Profile.'

function ImportStatus({ preview, progress }: { preview: HistoryPreview; progress: HistoryProgress }) {
  const links = preview.links ?? 0
  const checked = progress.linksChecked ?? 0
  const connecting = progress.processed === preview.visits && links > 0
  const status = connecting
    ? 'Checked ' + checked.toLocaleString() + ' of ' + count(links, 'link') + ' between visits.'
    : 'Checked ' + progress.processed.toLocaleString() + ' of ' + count(preview.visits, 'visit') + '.'
  return (
    <>
      <progress
        aria-label="History import"
        aria-valuetext={status}
        max={preview.visits + links}
        value={progress.processed + checked}
      />
      <p className="import-tip" role="status">
        {status} Stopping keeps the visits already imported.
      </p>
    </>
  )
}

export function HistoryImport({ back }: { back: () => void }) {
  const s = useUI()
  const [profileId, profile] = useState(current(s).profile.id)
  const [preview, show] = useState<HistoryPreview>()
  const [progress, report] = useState<HistoryProgress>()
  const [result, finish] = useState<HistoryImported>()
  const [review, reviewSites] = useState(false)
  const [reading, read] = useState(false)
  const [error, warn] = useState('')
  const ticket = useRef('')
  const target = s.data.profiles.find((p) => p.id === profileId)

  const plan = useMemo(
    () =>
      result?.suggestedSites?.length && !result.stopped
        ? suggestedTabs(s.data, profileId, result.suggestedSites)
        : undefined,
    [s.data, result, profileId],
  )

  useEffect(() => {
    const stop = window.arc.on('historyChanged', (id) => {
      if (id === profileId)
        finish((previous) =>
          previous?.suggestedSites ? { ...previous, suggestedSites: undefined } : previous,
        )
    })
    return () => {
      stop()
    }
  }, [profileId])

  useEffect(() => {
    const off = window.arc.on('historyImportProgress', (update) => {
      if (ticket.current === update.ticket) report(update)
    })
    return () => {
      off()
      if (ticket.current) void request('cancelHistoryImport', ticket.current)
      ticket.current = ''
    }
  }, [])

  async function choose() {
    const id = (ticket.current = uid())
    read(true)
    warn('')
    try {
      const source = await request('chooseHistory', id)
      if (ticket.current !== id || !source) return
      if ('error' in source) warn(source.error)
      else if (!source.visits) warn('There are no web visits in this file.')
      else show(source)
    } catch {
      if (ticket.current === id) warn(failure)
    } finally {
      if (ticket.current === id) read(false)
    }
  }

  async function start() {
    const id = ticket.current
    if (!target || !preview || progress || !id) return
    report({ ticket: id, added: 0, processed: 0 })
    try {
      const response = await request('importHistory', { ticket: id, profileId })
      if (ticket.current === id) finish(response)
    } catch {
      if (ticket.current === id)
        finish({ ticket: id, added: 0, processed: 0, stopped: true, error: failure })
    }
  }

  function reset() {
    if (ticket.current) void request('cancelHistoryImport', ticket.current)
    ticket.current = ''
    show(undefined)
    read(false)
    warn('')
  }

  if (result) {
    if (review && plan && result.suggestedSites)
      return <HistorySites plan={plan} sites={result.suggestedSites} back={() => reviewSites(false)} />
    const skipped = result.processed - result.added
    return (
      <Modal label="History Import Result" className="import">
        {result.stopped ? <History size={34} /> : <CheckCircle size={34} />}
        <h2>
          {result.stopped ? 'Import stopped' : result.added ? 'History imported' : 'Already up to date'}
        </h2>
        {result.error && <p role="alert">{result.error}</p>}
        <p>
          {result.added
            ? 'Added ' + count(result.added, 'visit') + ' to ' + (target?.name || 'this Profile') + '. '
            : ''}
          {skipped
            ? count(skipped, 'visit') + (skipped === 1 ? ' was' : ' were') + ' already in this Profile.'
            : ''}
        </p>
        {plan && (
          <button className="history-choice" onClick={() => reviewSites(true)}>
            <Star size={15} /> Choose Favorites and Pinned Tabs…
          </button>
        )}
        <div className="actions">
          <button className="secondary" onClick={back}>
            Back to Import
          </button>
          <button className="primary" autoFocus onClick={dismiss}>
            Done
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal label="Import Browsing History" className="import history-import">
      <History size={34} />
      <h2>
        {progress ? 'Importing history…' : preview ? 'Review your history' : 'Import browsing history'}
      </h2>
      {preview ? (
        <>
          <div className="import-help history-preview">
            <strong>
              {count(preview.visits, 'visit')} to {count(preview.pages, 'page')}
            </strong>
            <span>{dates.formatRange(preview.first, preview.last)}</span>
          </div>
          {progress ? (
            <>
              <ImportStatus preview={preview} progress={progress} />
              <div className="actions">
                <button
                  className="secondary"
                  onClick={() => void request('cancelHistoryImport', ticket.current)}
                >
                  Stop Import
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="profile-row row">
                Import into
                <i className="spacer" />
                <select
                  aria-label="Destination Profile"
                  value={profileId}
                  onChange={(e) => profile(e.target.value)}
                >
                  {!target && (
                    <option value={profileId} disabled>
                      Choose a Profile
                    </option>
                  )}
                  {reviewNames(s.data.profiles).map(({ entry: p, label }) => (
                    <option key={p.id} value={p.id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="import-tip">
                These pages will appear in History and Command Bar suggestions for this Profile. Visits
                you already have will be skipped.
              </p>
              <div className="actions">
                <button className="secondary" onClick={reset}>
                  Back
                </button>
                <button className="primary" autoFocus disabled={!target} onClick={() => void start()}>
                  Import History
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Quit Arc or the other Chromium browser first. Choose the file named <b>History</b> inside the
            Profile you want to import.
          </p>
          <div className="import-help">
            <h4>Arc on Mac</h4>
            <p>
              In the file picker, press ⇧⌘G and enter this path. Open <b>Default</b> or another Profile
              folder.
            </p>
            <code>~/Library/Application Support/Arc/User Data/</code>
          </div>
          <p className="import-tip">
            Only page titles, web addresses and visit times are imported. Your original file stays
            unchanged.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button className="secondary" onClick={back}>
              {reading ? 'Cancel' : 'Back'}
            </button>
            <button className="primary" autoFocus disabled={reading} onClick={() => void choose()}>
              <FolderOpen size={15} />
              {reading ? 'Reading…' : 'Choose History File…'}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
