import type { ReactNode } from 'react'
import { BrowserSwitch } from './BrowserSwitch'
import { SiteIcon, type SiteIconName } from './SettingsIcons'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { SettingsRoute } from '../../shared/browserSettings'
import type { Profile, Preferences } from '../../shared/types'
import { patchWorkspace, useUI } from '../store'
import { preference } from '../settings/Fields'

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
  icon?: LucideIcon | SiteIconName
  avatar?: ReactNode
  children?: ReactNode
}
function Title({ label, detail, icon: Icon, avatar }: RowProps) {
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
        {detail && <span className="ws-detail">{detail}</span>}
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
  ...props
}: RowProps & { value: boolean; change: (value: boolean) => void; disabled?: boolean }) {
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
