import { useCookieControls } from '../useCookieControls'
import { Group, Jump, Row, type SectionProps } from './Rows'

export function ThirdPartyCookies({go}:SectionProps){
  const {state,error,saving,change,pending}=useCookieControls()
  return <>
    <Group title="Third-party cookies">
      <Row label="Third-party cookies" detail="A site can embed content from other sites. Those sites can use cookies to recognize you as you browse. This choice applies to every Profile and window on this computer." />
      {state && <div className="ws-radios" role="radiogroup" aria-label="Third-party cookies">
        {[false,true].map(value=><label key={String(value)} className="ws-row">
          <input type="radio" name="third-party-cookies" checked={(pending??state.blocked)===value}
            disabled={saving||state.managed} onChange={()=>void change(value)}/>
          <span className="ws-name">{value?'Block third-party cookies':'Allow third-party cookies'}
            <span className="ws-detail">{value?'Some sign-ins and embedded content may stop working. Each site can still use its own cookies.':'Sites can use cookies across different websites, subject to their own cookie policies.'}</span>
          </span>
        </label>)}
      </div>}
      {state && <div role="status" aria-live="polite">
        <Row label={state.active?'Third-party cookies are currently blocked':'Third-party cookies are currently allowed'}
          detail={state.managed?'This setting is controlled by browser launch options.':
            state.active!==state.blocked?'Quit and reopen Arc Rebuilt to apply this change. Closing a window may leave the browser running.':
              'This setting takes effect when the browser starts.'}/>
      </div>}
      {error && <div role="alert" className="ws-row">{error}</div>}
    </Group>
    <Group><Jump label="See all site data and permissions" detail="Review sites and delete stored data" action={()=>go('content/all')}/></Group>
  </>
}