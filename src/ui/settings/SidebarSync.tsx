import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Eye, EyeOff, FolderSync, LockKeyhole } from 'lucide-react'
import type {
  SyncRequest,
  SyncReply,
  SyncSetup,
  SyncStatus,
  SyncTotals,
  SyncReview,
} from '../../shared/sidebarSync'
import { CheckBox } from '../common/Controls'
import { exportFile } from '../setup/Import'
import { request, useUI } from '../store'
import { Card, Row, Sheet } from './Fields'
import { renderRecoveryCard } from './membershipArt'
import './sync.css'

const titles = {
  choose: 'Sync Sidebar',
  new: 'Your Recovery Card',
  enter: 'Enter Your Recovery Phrase',
  join: 'Merge Sidebars',
  unlock: 'Unlock Sync',
  card: 'Your Recovery Card',
  manage: 'Sync Sidebar',
  stop: 'Turn Off Sync?',
  review: 'Review Changes',
}
type Panel = keyof typeof titles
const plural = (count: number, label: string) => count + ' ' + label + (count === 1 ? '' : 's')
function totals(data: SyncTotals) {
  return [plural(data.spaces, 'Space'), plural(data.folders, 'folder'), plural(data.tabs, 'tab')].join(
    ' · ',
  )
}
function lastSync(counts: NonNullable<SyncStatus['counts']>) {
  return new Date(counts.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
const phases = {
  off: 'Sync is off',
  on: 'Sync is on',
  paused: 'Sync paused',
  locked: 'Sync locked',
  waiting: 'Review changes',
  error: 'Sync interrupted',
}
function affected(review?: SyncReview) {
  const peeks = review?.peeks ?? 0
  const pages = review?.ids.length ?? 0
  return [pages || !peeks ? plural(pages, 'open tab') : '', peeks ? plural(peeks, 'Peek') : '']
    .filter(Boolean)
    .join(' and ')
}
function describe({ phase, counts, review, message }: SyncStatus) {
  if (phase === 'locked') return 'Use your Recovery Card'
  if (phase === 'waiting') return affected(review) + ' affected'
  if (phase === 'error') return message
  if (counts) return plural(counts.tabs, 'synced tab') + ' · ' + plural(counts.devices, 'device')
  return 'Use an encrypted folder to keep Spaces and tabs up to date.'
}

function RecoveryCard({
  phrase,
  busy,
  save,
  fail,
}: {
  phrase: string
  busy: boolean
  save: (image: string) => Promise<SyncReply | undefined>
  fail: (message: string) => void
}) {
  const art = useUI((s) => s.data.settings.memberArt ?? 0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  useLayoutEffect(() => {
    const picture = canvas.current!
    renderRecoveryCard(picture, phrase, art)
    return () => picture.getContext('2d')?.reset()
  }, [phrase, art])
  return (
    <>
      <canvas
        className="recovery-print"
        aria-label="Private Recovery Card"
        width="1080"
        height="612"
        ref={canvas}
      />
      <div className="recovery-tools">
        <button
          disabled={busy}
          className="pref-button"
          onClick={async () => {
            if ((await save(canvas.current!.toDataURL('image/png')))?.saved) setSaved(true)
          }}
        >
          {saved ? <Check size={14} /> : <Download size={14} />} {saved ? 'Saved' : 'Save Card…'}
        </button>
        <button
          disabled={busy}
          className="pref-button"
          onClick={async () => {
            try {
              await request('clipboard', { text: phrase })
              setCopied(true)
            } catch {
              fail('Could not copy your Recovery Phrase.')
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy Phrase'}
        </button>
      </div>
      <p>
        Keep this card separate from the sync folder. Anyone with both can read and change your tabs. Arc
        Rebuilt can’t recover a lost phrase.
      </p>
    </>
  )
}

function ReviewPages({ ids }: { ids: string[] }) {
  const items = useUI((s) => s.data.items)
  const required = new Set(ids)
  return (
    <div className="sync-open-pages" role="list" aria-label="Affected pages">
      {Object.values(items).map(
        (item) =>
          item.kind === 'tab' &&
          item.pages.map((page) => {
            if (!required.has(page.id)) return null
            const host = URL.parse(page.url)?.host
            return (
              <div role="listitem" key={page.id}>
                <bdi>{page.title || host || 'Untitled'}</bdi>
                {page.title && host && (
                  <small>
                    <bdi>{host}</bdi>
                  </small>
                )}
              </div>
            )
          }),
      )}
    </div>
  )
}

const cancelSetup = (id: string) => void request('sidebarSync', { op: 'cancel', id }).catch(() => {})
export function SidebarSync() {
  const [status, setStatus] = useState<SyncStatus>({ phase: 'off' })
  const [panel, display] = useState<Panel>()
  const [review, setReview] = useState<SyncReview>()
  const [setup, setSetup] = useState<SyncSetup>()
  const [phrase, type] = useState('')
  const [revealed, reveal] = useState(false)
  const [saved, acknowledge] = useState(false)
  const [remember, setRemember] = useState(false)
  const [available, setAvailable] = useState(false)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const working = useRef(false)
  const draft = useRef<string | undefined>(undefined)
  useEffect(() => {
    active.current = true
    const off = window.arc.on('sidebarSync', setStatus)
    let ready = true
    void request('sidebarSync', { op: 'status' }).then(
      (reply) => {
        if (!ready) return
        setStatus(reply.status)
        setAvailable(!!reply.canRemember)
        if (reply.error) fail(reply.error)
      },
      () => {
        if (ready) fail('Could not check sync status.')
      },
    )
    return () => {
      active.current = ready = false
      off()
      if (draft.current) cancelSetup(draft.current)
    }
  }, [])
  useLayoutEffect(() => {
    if (!panel) return
    const sheet = document.querySelector<HTMLElement>('.sync-sheet')
    if (!sheet) return
    const fields = () => Array.from(sheet.querySelectorAll<HTMLElement>('input, button:not(:disabled)'))
    fields()[0]?.focus()
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const buttons = fields()
      const i = buttons.findIndex((el) => el === document.activeElement)
      if (i < 0 || (event.shiftKey ? i === 0 : i === buttons.length - 1)) {
        event.preventDefault()
        buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus()
      }
    }
    window.addEventListener('keydown', onTab, true)
    return () => window.removeEventListener('keydown', onTab, true)
  }, [panel])

  async function send(action: SyncRequest) {
    if (working.current) return
    working.current = true
    setBusy(true)
    fail('')
    try {
      const reply = await request('sidebarSync', action)
      if (!active.current) {
        if (reply.setup) cancelSetup(reply.setup.id)
        return
      }
      setStatus(reply.status)
      if (reply.error) {
        fail(reply.error)
        return
      }
      if (reply.setup) {
        draft.current = reply.setup.id
        setSetup(reply.setup)
        setRemember(reply.setup.remember)
        type(reply.setup.phrase ?? '')
        reveal(false)
        display(reply.setup.step)
      }
      if (reply.phrase) {
        type(reply.phrase)
        display('card')
      }
      return reply
    } catch {
      if (active.current) fail('The sync request failed. Please try again.')
      return undefined
    } finally {
      working.current = false
      if (active.current) setBusy(false)
    }
  }
  function close() {
    if (working.current) return
    display(undefined)
    if (draft.current) cancelSetup(draft.current)
    draft.current = undefined
    setSetup(undefined)
    setReview(undefined)
    acknowledge(false)
    type('')
    reveal(false)
    setRemember(false)
    fail('')
  }
  async function finish(action: SyncRequest) {
    const result = await send(action)
    if (result) close()
  }
  const { phase, counts } = status
  const detail = phase === 'off' ? 'choose' : phase === 'locked' ? 'unlock' : 'manage'
  const enterPhrase = panel === 'enter' || panel === 'unlock'
  const submit = () => {
    if (!phrase.trim()) return
    if (panel === 'unlock') void finish({ op: 'unlock', phrase, remember })
    else if (setup) void send({ op: 'verify', id: setup.id, phrase })
  }
  const rememberChoice =
    (setup?.remember ?? available) ? (
      <CheckBox
        label="Remember on this device using the system keychain"
        checked={remember}
        onChange={setRemember}
      />
    ) : (
      <p className="sync-help">You’ll need this card to unlock sync after restarting Arc Rebuilt.</p>
    )
  const turnOff = (
    <button
      disabled={busy}
      className="secondary"
      onClick={() => {
        type('')
        reveal(false)
        fail('')
        display('stop')
      }}
    >
      Turn Off…
    </button>
  )
  return (
    <>
      <h3>Sync Sidebar</h3>
      <Card>
        <Row label={phases[phase]} help={describe(status)}>
          <button
            className="pref-button"
            onClick={() => {
              fail('')
              display(detail)
            }}
          >
            {phase === 'off' ? 'Turn On…' : phase === 'locked' ? 'Unlock…' : 'Manage…'}
          </button>
        </Row>
        <Row label="Import from a Browser">
          <button className="pref-button" onClick={() => void request('command', { id: 'import' })}>
            Import…
          </button>
        </Row>
        <Row label="Spaces and Tabs">
          <button className="pref-button" onClick={() => void exportFile('markdown')}>
            Export Data…
          </button>
        </Row>
      </Card>
      {!panel && error && (
        <p role="alert" className="sync-alert">
          {error}
        </p>
      )}
      {panel && (
        <Sheet title={titles[panel]} className="sync-sheet" width={408} close={close}>
          {panel === 'choose' && (
            <>
              <div className="sync-symbol">
                <FolderSync size={30} />
              </div>
              <p>
                Choose a folder that syncs between your computers, such as one in iCloud Drive or
                Dropbox. Choose the same folder on each computer.
              </p>
              <p>
                Arc Rebuilt encrypts your Spaces, themes, folders, pinned tabs, splits and Today tabs,
                including page titles and full web addresses.
              </p>
              <p className="sync-help">
                Favorites, Profiles, private tabs, passwords, history, Notes and Easels stay on this
                device. This works only with Arc Rebuilt.
              </p>
            </>
          )}
          {setup && (
            <p className="sync-folder">
              <FolderSync size={15} />
              <bdi>{setup.folder}</bdi>
            </p>
          )}
          {(panel === 'new' || panel === 'card') && (
            <>
              <RecoveryCard
                busy={busy}
                phrase={phrase}
                fail={fail}
                save={(image) => send({ op: 'saveCard', id: setup?.id, image })}
              />
              {panel === 'new' && (
                <>
                  <CheckBox label="I’ve saved my Recovery Card" checked={saved} onChange={acknowledge} />
                  {rememberChoice}
                </>
              )}
            </>
          )}
          {enterPhrase && (
            <>
              <p>Use the Recovery Phrase on the card you saved in Arc Rebuilt.</p>
              <div className="sync-entry">
                <input
                  aria-label="Recovery Phrase"
                  type={revealed ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={160}
                  value={phrase}
                  placeholder="Recovery Phrase"
                  className="field"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit()
                  }}
                  onChange={(event) => type(event.target.value)}
                />
                <button
                  aria-label={revealed ? 'Hide Recovery Phrase' : 'Show Recovery Phrase'}
                  onClick={() => reveal(!revealed)}
                >
                  {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {panel === 'unlock' && rememberChoice}
            </>
          )}
          {panel === 'join' && setup?.counts && (
            <>
              <p>
                <strong>{totals(setup.counts)}</strong>
              </p>
              <p>
                Merge the sidebar on this computer with the one in the folder. Changes, including closing
                a tab or deleting a Space, will sync on every connected device.
              </p>
              <p className="sync-help">
                Arc Rebuilt saves a local backup before applying incoming changes. Use Restore Data in
                the Command Bar to go back.
              </p>
              {rememberChoice}
            </>
          )}
          {panel === 'manage' && (
            <>
              {status.folder && (
                <p className="sync-folder">
                  <LockKeyhole size={14} />
                  <bdi>{status.folder}</bdi>
                </p>
              )}
              {status.message && (
                <p role="alert" className="sync-alert">
                  {status.message}
                </p>
              )}
              {counts && (
                <Card>
                  <Row label={phases[phase]} help={totals(counts)}>
                    <button
                      disabled={busy}
                      className="pref-button"
                      onClick={() => void send({ op: phase === 'paused' ? 'resume' : 'pause' })}
                    >
                      {phase === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                  </Row>
                  <Row
                    label={plural(counts.devices, 'device')}
                    help={'Last change · ' + lastSync(counts)}
                  >
                    {phase !== 'paused' && (
                      <button
                        className="pref-button"
                        disabled={busy}
                        onClick={() => void send({ op: 'run' })}
                      >
                        Sync Now
                      </button>
                    )}
                  </Row>
                  <Row
                    label="Recovery Card"
                    help={
                      status.remembered ? 'Saved in your system keychain' : 'Required after a restart'
                    }
                  >
                    <button
                      className="pref-button"
                      disabled={busy}
                      onClick={() => void send({ op: 'showCard' })}
                    >
                      View Card…
                    </button>
                  </Row>
                </Card>
              )}
              {phase === 'waiting' && <p>{describe(status)} by changes on another device.</p>}
            </>
          )}
          {panel === 'review' && (
            <>
              {phase !== 'waiting' ? (
                <p>{status.message ?? 'There are no longer any changes to review.'}</p>
              ) : review && review.token === status.review?.token ? (
                <>
                  <p>
                    Sync will close or replace {affected(review)}. Save any edits before applying these
                    changes.
                  </p>
                  {!!review.ids.length && <ReviewPages ids={review.ids} />}
                </>
              ) : (
                !error && (
                  <p>Changes arrived from another device. Review the new list before applying.</p>
                )
              )}
            </>
          )}
          {panel === 'stop' && (
            <p>
              This computer will stop syncing. Your sidebar and the encrypted files in the folder will
              stay in place. To reconnect, you’ll need your Recovery Card.
            </p>
          )}
          {error && (
            <p className="sync-alert" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            {(panel === 'unlock' || panel === 'manage') && turnOff}
            <div className="sync-spacer" />
            <button
              disabled={busy}
              className={
                panel === 'card' || (panel === 'manage' && phase !== 'waiting') ? 'primary' : 'secondary'
              }
              onClick={close}
            >
              {panel === 'card' || panel === 'manage' ? 'Done' : 'Cancel'}
            </button>
            {panel === 'choose' && (
              <button className="primary" disabled={busy} onClick={() => void send({ op: 'choose' })}>
                Choose Folder…
              </button>
            )}
            {enterPhrase && (
              <button className="primary" disabled={busy || !phrase.trim()} onClick={submit}>
                {panel === 'enter' ? 'Continue' : 'Unlock'}
              </button>
            )}
            {setup && (panel === 'new' || panel === 'join') && (
              <button
                className="primary"
                disabled={busy || (panel === 'new' && !saved)}
                onClick={() => void finish({ op: 'start', id: setup.id, remember })}
              >
                {panel === 'new' ? 'Turn On' : 'Merge Sidebars'}
              </button>
            )}
            {panel === 'manage' && phase === 'waiting' && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  setReview(status.review)
                  display('review')
                }}
              >
                Review Changes…
              </button>
            )}
            {panel === 'review' &&
              phase === 'waiting' &&
              (review && review.token === status.review?.token ? (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void finish({ op: 'apply', token: review.token })}
                >
                  Apply Changes
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    fail('')
                    setReview(status.review)
                  }}
                >
                  Update List
                </button>
              ))}
            {panel === 'stop' && (
              <button
                className="primary danger"
                disabled={busy}
                onClick={() => void finish({ op: 'stop' })}
              >
                Turn Off
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  )
}
