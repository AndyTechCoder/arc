import { useEffect, useRef, useState } from 'react'
import { CreditCard, KeyRound, MapPin } from 'lucide-react'
import { fieldNames, isCard, isAddress, pairableUsername } from '../../shared/formFields'
import type { AddressInput, ManagerInfo, ManagerRequest, ManagerView } from '../../shared/savedData'

export function Fill({ start, initial }: { start: ManagerInfo; initial: ManagerView }) {
  const destination = start.destination!
  const { origin, field } = destination
  const challenge = field === 'http'
  const [busy, wait] = useState(false)
  const [view, update] = useState(initial)
  const [id, choose] = useState('')
  const [include, setInclude] = useState(false)
  const [picked, setPicked] = useState<AddressInput[]>([])
  const turn = useRef(0)
  const passphrase = useRef<HTMLInputElement>(null)
  const api = window.savedData
  const open = view.status === 'unlocked'
  const empty = view.status === 'empty'
  const selection = view.items.find((item) => item.id === id)
  const stopped = view.error?.includes('Close this window')
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') api.close()
    }
    window.addEventListener('keydown', close)
    const off = api.onLock(() => {
      // The form stays mounted if the chooser locks before the first
      // submission. Clear its uncontrolled field on every lock event.
      if (passphrase.current) passphrase.current.value = ''
      turn.current++
      update(empty ? initial : { items: [], status: 'locked' })
      wait(false)
      setInclude(false)
      setPicked([])
      choose('')
    })
    return () => {
      off()
      window.removeEventListener('keydown', close)
    }
  }, [api, empty, initial])
  async function run(op: ManagerRequest) {
    wait(true)
    const gen = turn.current
    try {
      const data = await api.request(op)
      if (gen === turn.current) {
        update(data)
        setPicked([])
        // Selecting or unlocking a single match never sends it. The second
        // action names both the field being filled and the receiving origin.
        choose(!challenge && data.items.length === 1 ? data.items[0].id : '')
        wait(false)
      }
    } catch {
      api.close()
    }
  }
  const pair =
    open &&
    field === 'password' &&
    destination.offerUsername &&
    selection?.kind === 'passwords' &&
    pairableUsername(selection.subtitle)
  const includeUsername = !!pair && include
  const options = (open && isAddress(field) && selection?.availableFields) || []
  const included = options.filter((key) => picked.includes(key))
  const all = included.length === options.length
  const label = challenge ? 'Sign In' : 'Fill ' + fieldNames[field]
  return (
    <div className="picker">
      <h1>
        {isAddress(field) ? (
          <MapPin size={21} />
        ) : !challenge && isCard(field) ? (
          <CreditCard size={21} />
        ) : (
          <KeyRound size={21} />
        )}
        {challenge ? 'Use Saved Password' : label}
      </h1>
      <strong className="destination" dir="ltr">
        {origin}
      </strong>
      <p className="sub">
        <bdi>{start.profile}</bdi> ·{' '}
        {destination.field === 'http'
          ? `HTTP ${destination.scheme} authentication. Choose an account for this site and port. Sign In sends it to the server.`
          : includeUsername
            ? 'This site can read both fields after you fill them.'
            : included.length
              ? 'This site can read all the fields you fill.'
              : 'This site can read the value after you fill it.'}
      </p>
      {view.error && <p role="alert">{view.error}</p>}
      {empty ? (
        <p>
          In Settings, choose Profiles, then{' '}
          {isAddress(field)
            ? 'Passwords → Menu → Addresses'
            : !challenge && isCard(field)
              ? 'Credit Cards'
              : 'Passwords'}{' '}
          to add an entry first.
        </p>
      ) : stopped ? null : open ? (
        view.items.length > 0 ? (
          <div className="matches" role="group" aria-label="Matching entries">
            {view.items.map((item) => (
              <button
                key={item.id}
                disabled={busy}
                aria-pressed={id === item.id}
                onClick={() => {
                  if (item.id !== id) {
                    setInclude(false)
                    setPicked([])
                  }
                  choose(item.id)
                }}
              >
                <strong>{item.title}</strong>
                <span dir="auto">{item.subtitle || (challenge ? 'No username' : '')}</span>
              </button>
            ))}
          </div>
        ) : (
          <p>
            {isAddress(field)
              ? 'No saved addresses match this field.'
              : !challenge && isCard(field)
                ? 'No saved cards match this field.'
                : 'No saved login matches this exact website and port.'}
          </p>
        )
      ) : (
        <form
          id="unlock"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault()
            if (busy) return
            const input = e.currentTarget.elements.namedItem('phrase') as HTMLInputElement
            void run({ op: 'unlock', phrase: input.value })
            input.value = ''
          }}
        >
          <label>
            Passphrase for this Profile
            <input
              autoFocus
              ref={passphrase}
              name="phrase"
              type="password"
              autoComplete="new-password"
              required
              maxLength={1024}
            />
          </label>
        </form>
      )}
      {pair && (
        <label className="pair-username">
          <input
            type="checkbox"
            checked={includeUsername}
            disabled={busy}
            onChange={(event) => setInclude(event.currentTarget.checked)}
          />
          Include username
        </label>
      )}
      {options.length > 0 && (
        <div className="address-options" role="group" aria-labelledby="also-fill">
          <div className="choice-heading">
            <strong id="also-fill">Also fill empty fields</strong>
            {options.length > 1 && (
              <button type="button" disabled={busy} onClick={() => setPicked(all ? [] : options)}>
                {all ? 'Clear selection' : 'Select all'}
              </button>
            )}
          </div>
          <div className="choices">
            {options.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={included.includes(key)}
                  disabled={busy}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked
                    setPicked((keys) => (checked ? [...keys, key] : keys.filter((k) => k !== key)))
                  }}
                />
                {fieldNames[key]}
              </label>
            ))}
          </div>
        </div>
      )}
      <footer>
        {challenge && (
          <button
            type="button"
            className="manual"
            disabled={busy}
            onClick={(event) => {
              if (event.isTrusted) api.close('manual')
            }}
          >
            Enter Manually
          </button>
        )}
        <button type="button" className="outline" onClick={() => api.close()}>
          Cancel
        </button>
        {!empty &&
          !stopped &&
          (!open ? (
            <button form="unlock" className="positive" type="submit" disabled={busy}>
              {busy ? 'Unlocking…' : 'Unlock'}
            </button>
          ) : (
            <button
              type="button"
              className="positive"
              disabled={!selection || busy}
              onClick={(event) => {
                if (event.isTrusted && selection)
                  void run({
                    op: 'fill',
                    id,
                    includeUsername,
                    includeAddress: included.length ? included : undefined,
                  })
              }}
            >
              {includeUsername
                ? 'Fill Username and Password'
                : included.length
                  ? `Fill ${included.length + 1} fields`
                  : label}
            </button>
          ))}
      </footer>
    </div>
  )
}
