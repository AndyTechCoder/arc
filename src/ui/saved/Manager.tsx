import { shortcutCode } from '../../shared/shortcutCode'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleHelp,
  CreditCard,
  KeyRound,
  LockKeyhole,
  MapPin,
  Menu,
  Search,
  X,
} from 'lucide-react'
import {
  blankEntry,
  type ManagerAPI,
  type ManagerInfo,
  type ManagerRequest,
  type ManagerSection,
  type ManagerView,
  type SavedEntry,
} from '../../shared/savedData'
import { AddressEditor, Authentication, DeleteEntry, Dialog, Editor } from './Forms'
import { Fill } from './Fill'
import './manager.css'

declare global {
  interface Window {
    savedData: ManagerAPI
  }
}
const manager = window.savedData
type Panel =
  'csv' | 'review' | 'imported' | 'help' | 'unlock' | 'create' | 'change' | 'menu' | 'edit' | 'delete'
const locked: ManagerView = { status: 'locked', items: [] }

function Manager({ start, initial }: { start: ManagerInfo; initial: ManagerView }) {
  const [section, switchTo] = useState<ManagerSection>(start.section)
  const [view, setView] = useState<ManagerView>(initial)
  const [panel, show] = useState<Panel | undefined>(start.fromSwitch ? 'csv' : undefined)
  const [picked, select] = useState(false)
  const [limit, expand] = useState(120)
  const [entry, setEntry] = useState<SavedEntry>()
  const [busy, setBusy] = useState(false)
  const [message, announce] = useState('')
  const [query, type] = useState('')
  const [search, find] = useState(false)
  const epoch = useRef(0)
  const addresses = section === 'addresses'
  const [directory, setDirectory] = useState(start.addressDirectory)
  const source = addresses ? directory : undefined
  const passwords = section === 'passwords'
  const title = passwords ? 'Password Manager' : 'Settings'
  const empty = view.status === 'empty'
  const unlocked = view.status === 'unlocked'
  const addLabel = addresses ? 'Add address' : passwords ? 'Add password' : 'Add payment method'
  const list = view.items
    .filter(
      (item) =>
        item.kind === section &&
        (item.title + ' ' + item.subtitle).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.title.localeCompare(b.title))
  const close = () => {
    if (busy) return
    if (picked || view.review) void manager.request({ op: 'cancelImport' }).catch(() => {})
    select(false)
    show(undefined)
    setView((prev) => ({ ...prev, entry: undefined, error: undefined, review: undefined }))
    setEntry(undefined)
  }
  const switchSection = (next: ManagerSection) => {
    close()
    switchTo(next)
    type('')
    find(false)
    announce('')
  }
  const onLock = useEffectEvent(() => {
    epoch.current++
    // A native picker can take focus before a file is chosen. Only offer
    // a fresh selection if one was already made and no import is committing.
    const reselect = picked || (panel === 'review' && !busy)
    const prompt = panel === 'csv' && !busy
    const reset: ManagerView = { status: empty ? 'empty' : 'locked', items: [] }
    if (reselect) {
      reset.error = addresses
        ? 'This window locked. Choose Web Data again to continue.'
        : 'This window locked. Choose the CSV again to continue.'
    } else if (prompt) reset.error = view.error
    select(false)
    show(reselect || prompt ? 'csv' : undefined)
    setEntry(undefined)
    type('')
    find(false)
    setBusy(false)
    setView(reset)
    announce('')
  })
  useEffect(() => manager.onLock(onLock), [])
  useEffect(() => {
    document.title =
      (addresses ? 'Addresses' : passwords ? 'Password Manager' : 'Payment methods') +
      ' — ' +
      start.profile
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || panel || event.isComposing) return
      if (event.key === 'Escape') {
        if (search) {
          type('')
          find(false)
        } else manager.close()
        event.preventDefault()
      }
      if (shortcutCode(event) === 'KeyF' && (event.metaKey || event.ctrlKey) && unlocked) {
        event.preventDefault()
        find(true)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [panel, search, unlocked, passwords, addresses, start.profile])

  async function chooseSource(useSwitch = false) {
    if (busy) return
    setBusy(true)
    type('')
    find(false)
    show(undefined)
    setView(empty ? { status: 'empty', items: [] } : locked)
    try {
      // The native picker may lock this window as it takes focus. This
      // response has no entries or file contents. Unlock only afterwards.
      const op = useSwitch ? 'useSwitchAddresses' : addresses ? 'chooseAddresses' : 'choosePasswords'
      const result = await manager.request({ op })
      if (result.status === 'unlocked') return manager.close()
      if (result.switchCopyUnavailable) setDirectory(undefined)
      setView(result)
      select(!!result.chosen)
      if (result.chosen) show(result.status === 'empty' ? 'create' : 'unlock')
      else if (result.error) show('csv')
    } catch {
      manager.close()
    } finally {
      setBusy(false)
    }
  }
  async function send(request: ManagerRequest) {
    if (busy) return
    const gen = epoch.current
    setBusy(true)
    announce('')
    try {
      const { entry: edit, ...data } = await manager.request(request)
      if (gen !== epoch.current) return
      if (data.switchCopyUnavailable) setDirectory(undefined)
      setView(data)
      if (picked && data.status === 'unlocked') {
        select(false)
        show(data.review ? 'review' : 'csv')
        return
      }
      if (
        (request.op === 'importPasswords' || request.op === 'importAddresses') &&
        data.status === 'unlocked'
      ) {
        show(data.imported ? 'imported' : 'csv')
        return
      }
      if (data.error && (data.status === 'unlocked' || !unlocked)) return
      setEntry(undefined)
      show(undefined)
      if (data.status !== 'unlocked') {
        find(false)
        type('')
        return
      }
      if (request.op === 'edit' && edit) {
        setEntry(edit)
        show('edit')
      } else if (request.op === 'create') {
        setEntry(blankEntry(section))
        show('edit')
      } else if (request.op === 'save') {
        announce(addresses ? 'Address saved' : passwords ? 'Password saved' : 'Card saved')
        type('')
      } else if (request.op === 'remove') {
        announce(addresses ? 'Address deleted' : passwords ? 'Password deleted' : 'Card deleted')
      } else if (request.op === 'change') announce('Passphrase changed')
    } catch {
      if (gen === epoch.current) manager.close()
    } finally {
      if (gen === epoch.current) setBusy(false)
    }
  }
  function add() {
    if (!unlocked) return show(empty ? 'create' : 'unlock')
    setEntry(blankEntry(section))
    show('edit')
  }

  const props = { busy, error: view.error, cancel: close, send }
  return (
    <div className={passwords ? 'passwords' : 'payments'}>
      <header>
        <button className="icon" aria-label="Menu" onClick={() => show('menu')}>
          <Menu size={18} />
        </button>
        {passwords && (
          <svg
            className="key"
            width="24"
            height="24"
            fill="currentColor"
            viewBox="0 0 24 24"
            aria-hidden
          >
            <path
              fillRule="evenodd"
              d="M12.6 10H24v4h-2v4h-4v-4h-5.4a6.5 6.5 0 1 1 0-4ZM6.4 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z"
            />
          </svg>
        )}
        <h1>{title}</h1>
        <div className="space" />
        {search && (
          <input
            aria-label="Search saved entries"
            placeholder="Search"
            type="search"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => type(e.target.value)}
          />
        )}
        {unlocked && (
          <>
            <button
              className="icon"
              aria-label={search ? 'Close search' : 'Search'}
              onClick={() => {
                find(!search)
                type('')
              }}
            >
              {search ? <X size={17} /> : <Search size={17} />}
            </button>
            <button
              className="icon"
              aria-label="Lock saved data"
              title="Lock saved data"
              onClick={() => void send({ op: 'lock' })}
            >
              <LockKeyhole size={17} />
            </button>
          </>
        )}
        <button className="icon" aria-label="Help" onClick={() => show('help')}>
          <CircleHelp size={17} />
        </button>
      </header>
      <main>
        {!passwords && (
          <div className="page-title">
            <button aria-label="Back" className="icon" onClick={() => manager.close()}>
              <ArrowLeft size={17} />
            </button>
            {addresses ? 'Addresses and more' : 'Payments'}
          </div>
        )}
        <section>
          <div className="section-head">
            <h2>{addresses ? 'Addresses' : passwords ? 'Passwords' : 'Payment methods'}</h2>
            {(passwords || addresses) && (
              <button className="outline password-import" disabled={busy} onClick={() => show('csv')}>
                {addresses ? 'Import…' : 'Import CSV…'}
              </button>
            )}
            <button
              className="outline"
              disabled={busy}
              aria-label={empty || unlocked ? addLabel : 'Unlock saved data'}
              onClick={add}
            >
              {empty || unlocked ? 'Add' : 'Unlock'}
            </button>
          </div>
          {unlocked &&
            list.slice(0, limit).map((item) => (
              <button
                className="entry"
                key={item.id}
                disabled={busy}
                onClick={() => void send({ op: 'edit', id: item.id })}
              >
                {addresses ? (
                  <MapPin size={18} />
                ) : passwords ? (
                  <KeyRound size={18} />
                ) : (
                  <CreditCard size={18} />
                )}
                <span>
                  <strong>{item.title}</strong>
                  {item.subtitle && <small>{item.subtitle}</small>}
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
          {unlocked && list.length > limit && (
            <button className="outline" onClick={() => expand(limit + 120)}>
              Show more ({list.length - limit})
            </button>
          )}
          {!list.length && (
            <p className="empty">
              {empty || unlocked
                ? query
                  ? 'No matching entries'
                  : passwords
                    ? 'Saved passwords will appear here.'
                    : addresses
                      ? 'Saved addresses will appear here.'
                      : 'Saved payment methods will appear here.'
                : 'Unlock this Profile to view or edit saved entries.'}
              {empty && (
                <>
                  {' '}
                  <button className="link" onClick={() => show('help')}>
                    How your data is protected
                  </button>
                </>
              )}
            </p>
          )}
        </section>
        <div className="profile">
          <span>{start.profile}</span>
          <button className="link" onClick={() => manager.close()}>
            Done
          </button>
        </div>
        {message && (
          <p role="status">
            <Check size={16} />
            {message}
          </p>
        )}
        {!panel && view.error && <p role="alert">{view.error}</p>}
      </main>
      {panel === 'menu' && (
        <Dialog kind="menu" title={start.profile} cancel={close}>
          <nav>
            <button aria-current={passwords} onClick={() => switchSection('passwords')}>
              <KeyRound />
              Passwords
            </button>
            <button aria-current={addresses} onClick={() => switchSection('addresses')}>
              <MapPin />
              Addresses
            </button>
            <button aria-current={section === 'cards'} onClick={() => switchSection('cards')}>
              <CreditCard />
              Payment methods
            </button>
            {unlocked && (
              <>
                <button onClick={() => show('change')}>
                  <LockKeyhole />
                  Change passphrase
                </button>
                <button onClick={() => void send({ op: 'lock' })}>
                  <LockKeyhole />
                  Lock saved data
                </button>
              </>
            )}
            <button onClick={() => show('help')}>
              <CircleHelp />
              Help
            </button>
            <button onClick={() => manager.close()}>
              <ArrowLeft />
              Back to Profiles
            </button>
          </nav>
        </Dialog>
      )}
      {panel === 'csv' && (
        <Dialog title={addresses ? 'Import addresses' : 'Import passwords'} cancel={close}>
          <p className="profile-line">Save to {start.profile}</p>
          {addresses ? (
            <>
              {source ? (
                <p>
                  Quit Arc. Use <bdi>{source}</bdi> → Web Data from the folder you chose during the
                  switch, or choose another copy of this Profile’s file.
                </p>
              ) : (
                <p>
                  Quit Arc. Choose the file named Web Data inside the matching Profile folder under Arc →
                  User Data.
                </p>
              )}
              <p>
                Unlock this Profile to preview the number of local addresses. Only contact and postal
                fields will be included. Payment details and general form history are excluded.
              </p>
            </>
          ) : (
            <>
              <p>
                Choose the CSV you exported from this Profile in Arc’s Password Manager. It contains
                readable passwords. Keep it private.
              </p>
              <p>
                {empty ? 'Set a new passphrase' : 'Unlock this Profile again'} after choosing the file.
                You’ll review the counts before saving. Only HTTPS logins are supported.
              </p>
            </>
          )}
          {view.error && <p role="alert">{view.error}</p>}
          <footer>
            <button className="outline" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={source ? 'outline' : 'positive'}
              disabled={busy}
              onClick={() => chooseSource()}
            >
              {addresses ? 'Choose Web Data…' : 'Choose CSV…'}
            </button>
            {source && (
              <button className="positive" disabled={busy} onClick={() => chooseSource(true)}>
                Use Switch Copy
              </button>
            )}
          </footer>
        </Dialog>
      )}
      {panel === 'review' && view.review && (
        <Dialog title={addresses ? 'Review addresses' : 'Review passwords'} cancel={close}>
          <p className="profile-line">Save to {start.profile}</p>
          <p>
            {view.review.ready.toLocaleString()}{' '}
            {addresses
              ? view.review.ready === 1
                ? 'address'
                : 'addresses'
              : view.review.ready === 1
                ? 'login'
                : 'logins'}{' '}
            ready to import. Your existing entries will stay as they are.
          </p>
          <dl className="csv-counts">
            <dt>Already saved or repeated</dt>
            <dd>{view.review.duplicates}</dd>
            {!addresses && (
              <>
                <dt>Conflicting passwords or notes</dt>
                <dd>{view.review.conflicts}</dd>
              </>
            )}
            <dt>Unsupported or incomplete</dt>
            <dd>{view.review.unsupported}</dd>
          </dl>
          <p>These rows will be skipped. Check your original before removing any copies.</p>
          <footer>
            <button className="outline" disabled={busy} onClick={close}>
              {view.review.ready ? 'Cancel' : 'Done'}
            </button>
            {view.review.ready > 0 && (
              <button
                className="positive"
                disabled={busy}
                onClick={() =>
                  send({ op: addresses ? 'importAddresses' : 'importPasswords', id: view.review!.id })
                }
              >
                {addresses ? 'Import Addresses' : 'Import Passwords'}
              </button>
            )}
          </footer>
        </Dialog>
      )}
      {panel === 'imported' && (
        <Dialog title={addresses ? 'Addresses imported' : 'Passwords imported'} cancel={close}>
          <p>
            Added {view.imported}{' '}
            {addresses
              ? view.imported === 1
                ? 'address'
                : 'addresses'
              : view.imported === 1
                ? 'login'
                : 'logins'}{' '}
            to {start.profile} on this device.
          </p>
          {addresses ? (
            <p>
              Review your address book here. You can fill a field on an HTTPS page by right-clicking it
              and selecting an address.
            </p>
          ) : (
            <p>
              Verify the entries before deleting the unencrypted CSV and emptying it from the Trash. Keep
              your passphrase safe. It can’t be recovered.
            </p>
          )}
          <footer>
            <button className="positive" onClick={close}>
              Done
            </button>
          </footer>
        </Dialog>
      )}
      {panel === 'help' && (
        <Dialog title="Saved data on this device" cancel={close}>
          <p>
            Passwords, addresses and cards you add here are encrypted together for the {start.profile}{' '}
            Profile on this device. There’s no cloud sync or online passphrase recovery.
          </p>
          <p>
            Add passwords here or import a CSV you exported. Each login is matched to its exact HTTPS
            site. Payment details must be entered manually. Arc Rebuilt never submits forms for you.
          </p>
          <p>
            The window locks when it loses focus, when your computer sleeps and after three minutes of
            inactivity. Deleting the Profile removes its saved entries.
          </p>
          <p>This is a development build. Use sample data while evaluating it.</p>
          <footer>
            <button className="positive" onClick={close}>
              Done
            </button>
          </footer>
        </Dialog>
      )}
      {(panel === 'unlock' || panel === 'create' || panel === 'change') && (
        <Authentication kind={panel} profile={start.profile} {...props} />
      )}
      {panel === 'edit' && entry?.kind === 'addresses' && (
        <AddressEditor entry={entry} {...props} remove={() => show('delete')} />
      )}
      {panel === 'edit' && entry && entry.kind !== 'addresses' && (
        <Editor entry={entry} {...props} remove={() => show('delete')} />
      )}
      {panel === 'delete' && entry && (
        <DeleteEntry entry={entry} {...props} cancel={() => show('edit')} />
      )}
    </div>
  )
}
async function boot() {
  const start = await manager.start()
  document.documentElement.classList.toggle('dark', start.dark)
  const initial = await manager.request({ op: 'state' })
  createRoot(document.getElementById('manager')!).render(
    start.destination ? (
      <Fill start={start} initial={initial} />
    ) : (
      <Manager start={start} initial={initial} />
    ),
  )
}
void boot().catch(() => manager.close())
