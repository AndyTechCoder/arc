import { RadioChoices } from './RadioChoices'
import { Ban, Cookie, EyeOff, PanelsTopLeft, PanelTop, type LucideIcon } from 'lucide-react'
import { request, notifyError } from '../store'
import { useCookieControls } from '../useLaunchSetting'
import { Jump, Row, type SectionProps } from './Rows'

const allow = 'Allow third-party cookies'
const block = 'Block third-party cookies'
const title = (blocked: boolean) =>
  blocked ? 'Third-party cookies are blocked' : 'Third-party cookies are allowed'

export function useCookieLabel() {
  const { state } = useCookieControls()
  return state ? title(state.active) : 'Control how embedded sites use cookies across websites'
}

export function CookieLink({ go }: SectionProps) {
  const label = useCookieLabel()
  return <Jump icon={Cookie} label="Third-party cookies" detail={label} action={() => go('cookies')} />
}

const allowing: [LucideIcon, string][] = [
  [
    Cookie,
    'Sites can use third-party cookies to personalize content and ads, and learn about actions you take on other sites',
  ],
  [PanelsTopLeft, 'Site features that rely on third-party cookies should work as expected'],
  [EyeOff, 'This choice applies to every Profile and Incognito on this computer'],
]
const blocking: [LucideIcon, string][] = [
  [
    Ban,
    "Sites can't use third-party cookies to personalize content and ads, and learn about actions you take on other sites",
  ],
  [Cookie, 'Sites can still use cookies to see browsing activity on their own site'],
  [PanelTop, 'Site features that rely on third-party cookies may not work'],
]

const choices = [false, true].map((value) => ({
  value,
  label: value ? block : allow,
  explanation: (
    <div className="ws-cookie-points">
      {(value ? blocking : allowing).map(([Icon, text]) => (
        <div key={text}>
          <Icon size={18} aria-hidden="true" strokeWidth={2} />
          <span>{text}</span>
        </div>
      ))}
    </div>
  ),
}))

export function ThirdPartyCookies() {
  const { state, error, change, pending } = useCookieControls()
  return (
    <>
      <div className="ws-explanation">
        A site you visit can embed content from other sites, for example, images, ads, and text. Cookies
        set by these other sites are called third-party cookies.
      </div>
      {state && (
        <RadioChoices
          label="Third-party cookies"
          choices={choices}
          selected={pending ?? state.blocked}
          disabled={state.managed}
          choose={(value) => void change(value)}
        />
      )}
      <div className="ws-cookie-status" role="status" aria-live="polite">
        {state && (state.managed || state.active !== state.blocked) && (
          <Row
            label={title(state.active)}
            detail={
              state.managed
                ? 'Browser launch options control this setting.'
                : 'Quit and reopen Arc Rebuilt to apply this change to all Profiles and Incognito.'
            }
          >
            {!state.managed && (
              <button
                className="ws-button main"
                onClick={() => void request('window', 'applyCookieControls').catch(notifyError)}
              >
                Relaunch
              </button>
            )}
          </Row>
        )}
      </div>
      {error && (
        <div role="alert" className="ws-row">
          {error}
        </div>
      )}
    </>
  )
}
