import { useState } from 'react'
import { ChevronRight, Monitor } from 'lucide-react'
import { CheckBox } from '../common/Controls'
import { useGraphicsControls } from '../useLaunchSetting'

function saved(enabled: boolean) {
  return enabled ? 'Arc allowed graphics acceleration.' : 'Arc turned off graphics acceleration.'
}

export function GraphicsInvitation({
  enabled,
  checked,
  onChange,
}: {
  enabled: boolean
  checked: boolean
  onChange: (choice: boolean) => void
}) {
  return (
    <section className="switch-card switch-list">
      <CheckBox
        checked={checked}
        onChange={onChange}
        label={
          <span>
            <strong>Review graphics acceleration after switching</strong>
            <small>{saved(enabled)} Keep a reminder in the switch report and decide later.</small>
          </span>
        }
      />
    </section>
  )
}

function Choice({ enabled, busy }: { enabled: boolean; busy: boolean }) {
  const { state, change, error, saving } = useGraphicsControls()
  return (
    <div className="switch-graphics">
      {state && (
        <>
          <strong role="status">Current setting · {state.active ? 'On when available' : 'Off'}</strong>
          {state.managed ? (
            <span>Browser launch options control this setting.</span>
          ) : (
            <>
              {state.enabled !== state.active && (
                <span>
                  {state.enabled
                    ? 'Acceleration will be allowed after you quit and reopen Arc Rebuilt.'
                    : 'Acceleration will be off after you quit and reopen Arc Rebuilt.'}
                </span>
              )}
              {state.enabled !== enabled ? (
                <>
                  <span>
                    {enabled
                      ? 'Allow Chromium to use the GPU when available.'
                      : 'Use software rendering. Video and graphics may run more slowly.'}{' '}
                    This applies to all Profiles and Incognito on this device.
                  </span>
                  <button
                    className="secondary"
                    disabled={saving || busy}
                    onClick={() => void change(enabled)}
                  >
                    {enabled ? 'Allow Graphics Acceleration' : 'Turn Off Graphics Acceleration'}
                  </button>
                </>
              ) : (
                state.active === enabled && <span>This browser already uses Arc’s setting.</span>
              )}
            </>
          )}
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

export function ReviewGraphics({ enabled, busy }: { enabled: boolean; busy: boolean }) {
  const [open, expand] = useState(false)
  return (
    <section className="switch-card switch-follow">
      <details onToggle={(event) => expand(event.currentTarget.open)}>
        <summary>
          <Monitor size={17} />
          <span>
            Review graphics acceleration<small>{saved(enabled)}</small>
          </span>
          <ChevronRight size={14} />
        </summary>
        {open && <Choice enabled={enabled} busy={busy} />}
      </details>
    </section>
  )
}
