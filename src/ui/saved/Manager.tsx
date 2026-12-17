import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleHelp,
  CreditCard,
  KeyRound,
  LockKeyhole,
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
import { Authentication, DeleteEntry, Dialog, Editor } from './Forms'
import { Fill } from './Fill'
import './manager.css'

declare global {
  interface Window {
    savedData: ManagerAPI
  }
}
const manager = window.savedData
type Panel = 'help' | 'unlock' | 'create' | 'change' | 'menu' | 'edit' | 'delete'
const locked: ManagerView = { status: 'locked', items: [] }

function Manager({ start, initial }: { start: ManagerInfo; initial: ManagerView }) {
  const [section, switchTo] = useState<ManagerSection>(start.section)
  const [view, setView] = useState<ManagerView>(initial)
  const [panel, show] = useState<Panel>()
  const [entry, setEntry] = useState<SavedEntry>()
  const [busy, setBusy] = useState(false)
  const [message, announce] = useState('')
  const [query, type] = useState('')
  const [search, find] = useState(false)
  const epoch = useRef(0)
  const passwords = section === 'passwords'
  const title = passwords ? 'Password Manager' : 'Settings'
  const empty = view.status === 'empty'
  const unlocked = view.status === 'unlocked'
  const addLabel = passwords ? 'Add password' : 'Add payment method'
  const list = view.items
    .filter(
      (item) =>
        item.kind === section &&
        (item.title + ' ' + item.subtitle).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.title.localeCompare(b.title))
  const close = () => {
    if (busy) return
    show(undefined)
    setView((prev) => ({ ...prev, entry: undefined, error: undefined }))
    setEntry(undefined)
  }
  const switchSection = (next: ManagerSection) => {
    close()
    switchTo(next)
    type('')
    find(false)
    announce('')
  }
  useEffect(
    () =>
      manager.onLock(() => {
        epoch.current++
        show(undefined)
        setEntry(undefined)
        type('')
        find(false)
        setBusy(false)
        setView((previous) => (previous.status === 'empty' ? { status: 'empty', items: [] } : locked))
        announce('')
      }),
    [],
  )
  useEffect(() => {
    document.title = (passwords ? 'Password Manager' : 'Payment methods') + ' — ' + start.profile
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || panel || event.isComposing) return
      if (event.key === 'Escape') {
        if (search) {
          type('')
          find(false)
        } else manager.close()
        event.preventDefault()
      }
      if (event.code === 'KeyF' && (event.metaKey || event.ctrlKey) && unlocked) {
        event.preventDefault()
        find(true)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [panel, search, unlocked, passwords, start.profile])

  async function send(request: ManagerRequest) {
    if (busy) return
    const gen = epoch.current
    setBusy(true)
    announce('')
    try {
      const { entry: edit, ...data } = await manager.request(request)
      if (gen !== epoch.current) return
      setView(data)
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
        announce(passwords ? 'Password saved' : 'Card saved')
        type('')
      } else if (request.op === 'remove') {
        announce(passwords ? 'Password deleted' : 'Card deleted')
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
            <button aria-label="Back to Profiles" className="icon" onClick={() => manager.close()}>
              <ArrowLeft size={17} />
            </button>
            Payments
          </div>
        )}
        <section>
          <div className="section-head">
            <h2>{passwords ? 'Passwords' : 'Payment methods'}</h2>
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
            list.map((item) => (
              <button
                className="entry"
                key={item.id}
                disabled={busy}
                onClick={() => void send({ op: 'edit', id: item.id })}
              >
                {passwords ? <KeyRound size={18} /> : <CreditCard size={18} />}
                <span>
                  <strong>{item.title}</strong>
                  {item.subtitle && <small>{item.subtitle}</small>}
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
          {!list.length && (
            <p className="empty">
              {empty || unlocked
                ? query
                  ? 'No matching entries'
                  : passwords
                    ? 'Saved passwords will appear here.'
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
            <button aria-current={!passwords} onClick={() => switchSection('cards')}>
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
      {panel === 'help' && (
        <Dialog title="Saved data on this device" cancel={close}>
          <p>
            Passwords and cards you add here are encrypted together for the {start.profile} Profile on
            this device. There’s no cloud sync or online passphrase recovery.
          </p>
          <p>
            Only the entries you add here are listed. Arc Rebuilt doesn’t import passwords or payment
            details, read sign-in forms or submit them for you.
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
      {panel === 'edit' && entry && <Editor entry={entry} {...props} remove={() => show('delete')} />}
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
