import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Cookie } from 'lucide-react'
import type { SwitchCookieReview } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { useCookieControls } from '../useCookieControls'

function note(kind: SwitchCookieReview) {
  if (kind === 'third-party') return 'Arc blocked third-party cookies.'
  if (kind === 'rules') return 'Arc saved cookie rules that can’t be copied.'
  return 'Arc blocked third-party cookies and saved other cookie rules.'
}
export function CookieInvitation({
  name,
  directory,
  review,
  checked,
  onChange,
}: {
  name: string
  directory: string
  review: SwitchCookieReview
  checked: boolean
  onChange: () => void
}) {
  return (
    <CheckBox
      checked={checked}
      onChange={onChange}
      label={
        <span>
          <strong>
            Review cookie settings for <bdi>{name}</bdi> after switching
          </strong>
          <small>
            {directory} · {note(review)} Add a reminder to the switch report. Your settings won’t change.
          </small>
        </span>
      }
    />
  )
}

function BlockingChoice({ busy }: { busy: boolean }) {
  const { state, error, saving, change } = useCookieControls()
  const [confirmed, confirm] = useState(false)
  const action = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (state && !state.blocked) action.current?.scrollIntoView({ block: 'nearest' })
    confirm(false)
  }, [state?.blocked])
  return (
    <>
      {state && (
        <strong role="status">
          {state.active
            ? 'Third-party cookies are currently blocked.'
            : 'Third-party cookies are currently allowed.'}
        </strong>
      )}
      {state && state.active !== state.blocked && (
        <span>
          {state.blocked
            ? 'Quit and reopen Arc Rebuilt to start blocking third-party cookies.'
            : 'Third-party cookies will be allowed after you quit and reopen Arc Rebuilt.'}
        </span>
      )}
      {state?.managed && <span>Browser launch options control this setting.</span>}
      {state && !state.managed && !state.blocked && (
        <>
          <span>
            This applies to all Profiles and Incognito on this computer. Some sign-ins and embedded
            content may stop working.
          </span>
          <CheckBox
            checked={confirmed}
            disabled={busy || saving}
            onChange={confirm}
            label="Block for all Profiles and Incognito"
          />
          <button
            ref={action}
            className="secondary"
            disabled={!confirmed || busy || saving}
            onClick={() => {
              confirm(false)
              void change(true)
            }}
          >
            {state.active ? 'Keep blocking third-party cookies' : 'Block after restart'}
          </button>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </>
  )
}
export function ReviewCookies({ review, busy }: { review: SwitchCookieReview; busy: boolean }) {
  const [open, expand] = useState(false)
  return (
    <details onToggle={(event) => expand(event.currentTarget.open)}>
      <summary>
        <Cookie size={17} />
        <span>
          Review cookie settings<small>{note(review)}</small>
        </span>
        <ChevronRight size={14} />
      </summary>
      {open && (
        <div className="switch-dns">
          {review !== 'third-party' && (
            <span>
              Site exceptions, restrictions on all cookies and rules to clear data on exit stay in Arc.
              Blocking third-party cookies alone can’t reproduce those rules.
            </span>
          )}
          {review !== 'rules' && <BlockingChoice busy={busy} />}
        </div>
      )}
    </details>
  )
}
