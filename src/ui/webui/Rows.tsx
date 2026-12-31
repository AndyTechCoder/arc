import type { ReactNode } from 'react'
import { BrowserSwitch } from './BrowserSwitch'
import { ExtensionIndicator } from './ExtensionIndicator'
import { SiteIcon, type SiteIconName } from './SettingsIcons'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { SettingsRoute } from '../../shared/browserSettings'
import type { Profile, Preferences } from '../../shared/types'
import { patchWorkspace, useUI } from '../store'
import { preference } from '../settings/Fields'
import { openURL } from '../browser/navigation'

export type SectionProps = {
  profile: Profile
  route: SettingsRoute
  go: (route: SettingsRoute) => void
  siteFilter?: string
  viewSite?: (site: string) => void
}
export function editProfile(id: string, edit: (p: Profile) => void) {
  patchWorkspace((data) => {
    const profile = data.profiles.find((p) => p.id === id)
    if (profile) edit(profile)
  })
}

type RowProps = {
  label: string
  detail?: ReactNode
  learnMore?: {
    label: string
    topic: 'opt_out_request' | 'performance_personalization' | 'performance_preload_pages'
  }
  icon?: LucideIcon | SiteIconName
  avatar?: ReactNode
  children?: ReactNode
}
function Title({ label, detail, icon: Icon, avatar, learnMore }: RowProps) {
  const help =
    learnMore &&
    (learnMore.topic === 'performance_preload_pages'
      ? 'https://support.google.com/chrome/?p=performance_preload_pages'
      : 'https://support.google.com/chrome?p=' + learnMore.topic)
  return (
    <>
      {avatar ? (
        <span className="ws-avatar" aria-hidden="true">
          {avatar}
        </span>
      ) : typeof Icon === 'string' ? (
        <SiteIcon name={Icon} className="ws-icon" />
      ) : (
        Icon && <Icon className="ws-icon" size={19} />
      )}
      <span className="ws-name">
        {label}
        {detail && (
          <span className="ws-detail">
            {detail}
            {learnMore && help && (
              <>
                {' '}
                <a
                  className="ws-link"
                  href={help}
                  onClick={(event) => {
                    event.preventDefault()
                    openURL(help)
                  }}
                >
                  {learnMore.label}
                </a>
              </>
            )}
          </span>
        )}
      </span>
    </>
  )
}
export function Row({ children, ...props }: RowProps) {
  return (
    <div className="ws-row">
      <Title {...props} />
      {children}
    </div>
  )
}
export function Jump({ action, children, ...props }: RowProps & { action: () => void }) {
  return (
    <button className="ws-row" aria-label={props.label} onClick={action}>
      <Title {...props} />
      {children ?? <ChevronRight size={16} strokeWidth={2.4} />}
    </button>
  )
}
export function Switch({
  value,
  change,
  disabled,
  enforcedBy,
  ...props
}: RowProps & {
  value: boolean
  change: (value: boolean) => void
  disabled?: boolean
  enforcedBy?: string
}) {
  // Keep the help link separate from the switch's button and its drag
  // target. A click on the rest of the row still changes the preference.
  if (props.learnMore || enforcedBy)
    return (
      <div
        className="ws-row ws-help-toggle"
        onClick={(event) => {
          if (!disabled && !(event.target as Element).closest('button, a')) change(!value)
        }}
      >
        <Title {...props} />
        {enforcedBy && <ExtensionIndicator label={props.label} name={enforcedBy} />}
        <BrowserSwitch
          className="ws-toggle-control"
          label={props.label}
          value={value}
          disabled={disabled}
          change={change}
        />
      </div>
    )
  return (
    <BrowserSwitch
      className="ws-row"
      label={props.label}
      value={value}
      disabled={disabled}
      change={change}
    >
      <Title {...props} />
    </BrowserSwitch>
  )
}
type Flag = { [K in keyof Preferences]-?: Preferences[K] extends boolean ? K : never }[keyof Preferences]
export function Setting({ name, ...props }: RowProps & { name: Flag; disabled?: boolean }) {
  const value = useUI((s) => s.data.settings[name])
  return <Switch {...props} value={value} change={(next) => preference(name, next)} />
}
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="ws-group">
      {title && <h2>{title}</h2>}
      <div className="ws-card">{children}</div>
    </section>
  )
}
