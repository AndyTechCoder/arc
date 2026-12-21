import { useLayoutEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import { Eye, EyeOff, RefreshCw } from 'lucide-react'
import {
  cardNumber,
  currentCard,
  loginOrigin,
  type ManagerRequest,
  type SavedEntry,
  type SavedAddress,
  type AddressFields,
  addressFields,
} from '../../shared/savedData'

export interface FormProps {
  cancel: () => void
  busy: boolean
  error?: string
  send: (op: ManagerRequest) => void
}

export function Dialog({
  title,
  cancel,
  children,
  kind = '',
}: {
  title: string
  cancel: () => void
  children: ReactNode
  kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const target = dialog.querySelector<HTMLInputElement>('input')
    if (target) target.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={kind}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          const rect = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < rect.x ||
            e.clientX > rect.right ||
            e.clientY < rect.y ||
            e.clientY > rect.bottom
          )
            cancel()
        }
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

function Actions({
  busy,
  cancel,
  label,
  disabled = false,
  remove,
}: Omit<FormProps, 'send'> & { label: string; disabled?: boolean; remove?: () => void }) {
  return (
    <footer>
      {remove && (
        <button type="button" className="negative" disabled={busy} onClick={remove}>
          Delete
        </button>
      )}
      <button type="button" className="outline" disabled={busy} onClick={cancel}>
        Cancel
      </button>
      <button type="submit" className="positive" disabled={busy || disabled}>
        {busy ? 'Please wait…' : label}
      </button>
    </footer>
  )
}
function field(data: FormData, name: string) {
  return String(data.get(name) ?? '')
}

export function Authentication({
  kind,
  profile,
  cancel,
  error,
  busy,
  send,
}: FormProps & { profile: string; kind: 'unlock' | 'create' | 'change' }) {
  const [mismatch, setMismatch] = useState(false)
  const create = kind === 'create',
    change = kind === 'change',
    unlock = kind === 'unlock'
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    const phrase = field(data, 'phrase')
    if (!unlock && phrase !== field(data, 'confirm')) {
      setMismatch(true)
      return
    }
    if (change) send({ op: 'change', phrase, current: field(data, 'current') })
    else send({ op: kind, phrase })
  }
  return (
    <Dialog
      title={create ? 'Protect your saved data' : change ? 'Change passphrase' : 'Unlock saved data'}
      cancel={cancel}
    >
      <form autoComplete="off" onSubmit={submit} onChange={() => setMismatch(false)}>
        <p>
          {create
            ? 'Choose a new passphrase to encrypt passwords, addresses and cards on this device. You’ll need it to unlock this Profile.'
            : change
              ? 'Use a new passphrase to re-encrypt passwords and cards in this Profile.'
              : 'Enter the passphrase you created here to unlock passwords and cards.'}
        </p>
        <p className="profile-line">Arc Rebuilt · {profile}</p>
        {change && (
          <label>
            Current passphrase
            <input name="current" autoComplete="off" type="password" required maxLength={1024} />
          </label>
        )}
        <label>
          {unlock ? 'Passphrase' : 'New passphrase'}
          <input
            name="phrase"
            type="password"
            autoComplete="new-password"
            required
            maxLength={1024}
            minLength={12}
            placeholder={unlock ? '' : 'At least 12 characters'}
          />
        </label>
        {!unlock && (
          <>
            <label>
              Confirm passphrase
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
                maxLength={1024}
              />
            </label>
            <p>Keep a copy somewhere safe. There’s no reset or online recovery.</p>
          </>
        )}
        {mismatch ? (
          <p role="alert">The passphrases don’t match.</p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        <Actions label={create ? 'Continue' : change ? 'Save' : 'Unlock'} cancel={cancel} busy={busy} />
      </form>
    </Dialog>
  )
}

// Generate uniformly from a 64-character alphabet with the platform CSPRNG.
function strongPassword() {
  const pool = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-'
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => pool[n & 63]).join('')
}

export function Editor({
  entry,
  error,
  send,
  cancel,
  busy,
  remove,
}: FormProps & { entry: Exclude<SavedEntry, SavedAddress>; remove: () => void }) {
  const [show, reveal] = useState(false)
  const [secret, change] = useState(entry.kind === 'cards' ? entry.number : entry.password)
  const [site, setSite] = useState(entry.kind === 'passwords' ? entry.site : '')
  const [invalid, markInvalid] = useState(false)
  const login = entry.kind === 'passwords'
  const title = entry.id
    ? login
      ? 'Edit password'
      : 'Edit card'
    : login
      ? 'Add new password'
      : 'Add card'
  const year = new Date().getFullYear()
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = new FormData(e.currentTarget)
    if (entry.kind === 'passwords') {
      if (!loginOrigin(site) || !secret) return markInvalid(true)
      send({
        op: 'save',
        entry: {
          ...entry,
          site,
          username: field(values, 'username'),
          password: secret,
          note: field(values, 'note'),
        },
      })
    } else {
      const date = { month: Number(field(values, 'month')), year: Number(field(values, 'year')) }
      if (!cardNumber(secret) || !currentCard(date)) return markInvalid(true)
      send({
        op: 'save',
        entry: {
          ...entry,
          ...date,
          number: secret,
          name: field(values, 'name'),
          nickname: field(values, 'nickname'),
        },
      })
    }
  }
  const label = login ? 'password' : 'card number'
  const input = (
    <div className="secret">
      <label>
        {login ? 'Password' : 'Card number'}
        <input
          name="secret"
          type={show ? 'text' : 'password'}
          spellCheck={false}
          autoComplete="off"
          inputMode={login ? 'text' : 'numeric'}
          maxLength={login ? 2048 : 32}
          value={secret}
          onChange={(e) => change(e.target.value)}
          required
        />
      </label>
      <button
        type="button"
        className="icon"
        aria-label={(show ? 'Hide ' : 'Show ') + label}
        onClick={() => reveal(!show)}
      >
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  )
  return (
    <Dialog kind="editor" title={title} cancel={cancel}>
      <form onSubmit={submit} onChange={() => markInvalid(false)} autoComplete="off">
        {entry.kind === 'passwords' ? (
          <>
            <label>
              Site
              <input
                name="site"
                value={site}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={2048}
                onChange={(e) => setSite(e.target.value)}
                required
                placeholder="example.com"
              />
            </label>
            <label>
              Username
              <input
                name="username"
                autoComplete="off"
                maxLength={512}
                defaultValue={entry.username}
                autoCapitalize="off"
                autoCorrect="off"
              />
            </label>
            {input}
            <div className="password-tip">
              <span>
                {loginOrigin(site)
                  ? 'Saved for ' + loginOrigin(site)
                  : 'Use the current password for this site'}
              </span>
              <button
                type="button"
                className="link"
                onClick={() => {
                  change(strongPassword())
                  reveal(true)
                }}
              >
                <RefreshCw size={14} />
                Generate
              </button>
            </div>
            <label>
              Note
              <textarea name="note" maxLength={2048} defaultValue={entry.note} spellCheck={false} />
            </label>
          </>
        ) : (
          <>
            <label>
              Name on card
              <input name="name" maxLength={128} defaultValue={entry.name} />
            </label>
            {input}
            <div className="expiry">
              <label>
                Expiration month
                <select name="month" defaultValue={entry.month}>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {String(i + 1).padStart(2, '0')}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Expiration year
                <select name="year" defaultValue={entry.year}>
                  {Array.from({ length: Math.max(21, entry.year - year + 1) }, (_, i) => (
                    <option key={i}>{year + i}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Card nickname
              <input name="nickname" maxLength={64} defaultValue={entry.nickname} />
            </label>
            <p>Only save your own cards. Security codes aren’t stored.</p>
          </>
        )}
        {invalid ? (
          <p role="alert">
            {login
              ? 'Enter a valid site that uses HTTPS.'
              : 'Check the card number and expiration date.'}
          </p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        <Actions
          label="Save"
          disabled={!secret || (login && !site.trim())}
          busy={busy}
          cancel={cancel}
          remove={entry.id ? remove : undefined}
        />
      </form>
    </Dialog>
  )
}

export function DeleteEntry({ entry, error, send, cancel, busy }: FormProps & { entry: SavedEntry }) {
  const password = entry.kind === 'passwords'
  return (
    <Dialog
      title={
        entry.kind === 'addresses' ? 'Delete address?' : password ? 'Delete password?' : 'Delete card?'
      }
      cancel={cancel}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) send({ op: 'remove', id: entry.id })
        }}
      >
        <p>
          {password
            ? 'The saved login for ' + entry.site
            : entry.kind === 'addresses'
              ? 'The selected address'
              : 'The card ending in ' + entry.number.slice(-4)}{' '}
          will be removed from this Profile on this device.
        </p>
        {error && <p role="alert">{error}</p>}
        <Actions label="Delete" cancel={cancel} busy={busy} />
      </form>
    </Dialog>
  )
}

export function AddressEditor({
  entry,
  error,
  send,
  cancel,
  busy,
  remove,
}: FormProps & { entry: SavedAddress; remove: () => void }) {
  const keys = Object.keys(addressFields) as (keyof AddressFields)[]
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = new FormData(e.currentTarget)
    const fields: AddressFields = {}
    for (const key of keys) fields[key] = field(values, key)
    send({ op: 'save', entry: { ...entry, fields } })
  }
  return (
    <Dialog kind="address-editor" title={entry.id ? 'Edit address' : 'Add address'} cancel={cancel}>
      <form autoComplete="off" onSubmit={submit}>
        <div>
          {keys.map((key) => (
            <label key={key}>
              {addressFields[key]}
              <input
                name={key}
                maxLength={512}
                defaultValue={entry.fields[key]}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <Actions label="Save" cancel={cancel} busy={busy} remove={entry.id ? remove : undefined} />
      </form>
    </Dialog>
  )
}
