import { useState } from 'react'
import { Check, Contact, CreditCard, ExternalLink, KeyRound, type LucideIcon } from 'lucide-react'
import { settingsPages } from '../../shared/browserSettings'
import { avatarLabels, builtInAvatar, defaultAvatar } from '../../shared/profileAvatar'
import { ProfileAvatar } from '../common/ProfileAvatar'
import { ProfileColorPicker } from './ProfileColorPicker'
import { savedSections } from '../../shared/settingsManager'
import { fillSetting } from '../../shared/extensionPrivacy'
import {
  removeFillBlock,
  extensionFillBlocks,
  type FillBlocks,
  type FillCategory,
} from '../../shared/fillBlocks'
import type { ExtensionInfo } from '../../shared/bridge'
import { ExtensionIndicator } from './ExtensionIndicator'
import { SiteListIcon } from './SiteListControls'
import { SiteIcon } from './SettingsIcons'
import { useExtensions } from '../browser/Utility'
import { execute } from '../browser/actions'
import { focusSpace } from '../browser/navigation'
import { notifyError, request, toast, useUI } from '../store'
import { editProfile, Group, Jump, Row, Switch, type SectionProps } from './Rows'

const pictures = [
  '🙂',
  '😎',
  '🥳',
  '👾',
  '🤖',
  '🐱',
  '🐶',
  '🦊',
  '🐼',
  '🐸',
  '🐙',
  '🦉',
  '🐧',
  '🐳',
  '🐝',
  '🦋',
  '🌵',
  '🌻',
  '🍀',
  '🌎',
  '🌈',
  '🌙',
  '⚡️',
  '☀️',
  '🍊',
  '🍒',
  '🍎',
  '🥑',
  '🍕',
  '🍩',
  '☕️',
  '🍿',
  '🎨',
  '🎸',
  '📷',
  '🎬',
  '🎧',
  '📚',
  '🧠',
  '🏀',
  '⚽️',
  '🎯',
  '🚲',
  '✈️',
  '🚀',
  '🏠',
  '💼',
  '💎',
]
function CustomizeProfile({ profile: p, pageId }: SectionProps & { pageId: string }) {
  const [draft, change] = useState<string>()
  const spaces = useUI((s) => s.data.spaces)
  const spaceId = useUI((s) => s.spaceId)
  const name = draft ?? p.name
  const choices = p.icon && !pictures.includes(p.icon) ? [p.icon, ...pictures] : pictures
  function save() {
    if (draft === undefined) return
    const next = draft.trim()
    if (next && next !== p.name)
      editProfile(p.id, (target) => {
        target.name = next
      })
    change(undefined)
  }
  return (
    <>
      <section className="ws-profile-section ws-profile-name">
        <h3>
          <label htmlFor={'name-' + pageId}>Name your Arc profile</label>
        </h3>
        <div>
          <input
            id={'name-' + pageId}
            aria-label="Profile name"
            placeholder="Enter a profile name"
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            value={name}
            onChange={(e) => change(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.stopPropagation()
                change(undefined)
                e.currentTarget.select()
              }
            }}
          />
        </div>
      </section>
      <ProfileColorPicker profile={p} pageId={pageId} key={p.id} />
      <section className="ws-profile-section">
        <h3 id={'profile-' + pageId}>Pick an avatar</h3>
        <div role="radiogroup" aria-labelledby={'profile-' + pageId}>
          <div className="ws-profile-art">
            {avatarLabels.map((title, index) => {
              if (index < defaultAvatar && p.avatarIndex !== index) return null
              return (
                <label key={index}>
                  <input
                    type="radio"
                    name={'avatar-' + pageId}
                    aria-label={index < defaultAvatar ? 'Earlier ' + title : title}
                    checked={p.avatarIndex === index}
                    onChange={() =>
                      editProfile(p.id, (target) => {
                        target.avatarIndex = index
                      })
                    }
                  />
                  <span>
                    <ProfileAvatar index={index} profile={p} size={72} />
                    <Check aria-hidden="true" size={23} strokeWidth={2.6} />
                  </span>
                </label>
              )
            })}
          </div>
          <h3>Emoji</h3>
          <div className="ws-avatars">
            {choices.map((icon) => (
              <label key={icon}>
                <input
                  type="radio"
                  name={'avatar-' + pageId}
                  checked={!builtInAvatar(p.avatarIndex) && icon === p.icon}
                  aria-label={icon}
                  onChange={() =>
                    editProfile(p.id, (target) => {
                      delete target.avatarIndex
                      target.icon = icon
                    })
                  }
                />
                <span aria-hidden="true">{icon}</span>
              </label>
            ))}
          </div>
        </div>
      </section>
      <h3>Spaces using this profile</h3>
      {spaces
        .filter((s) => s.profileId === p.id)
        .map((s) =>
          s.id === spaceId ? (
            <Row key={s.id} label={s.name} detail="Current Space" />
          ) : (
            <Jump key={s.id} label={s.name} action={() => focusSpace(s.id, 'switch')} />
          ),
        )}
      <Jump label="Manage profiles" action={() => execute('settings:Profiles')}>
        <ExternalLink size={17} />
      </Jump>
    </>
  )
}

const options: Record<keyof typeof savedSections, { icon: LucideIcon; label: string; button: string }> =
  {
    passwords: {
      icon: KeyRound,
      label: 'Offer to fill usernames and passwords',
      button: 'Open Password Manager',
    },
    payments: {
      icon: CreditCard,
      label: 'Offer to fill payment methods',
      button: 'Manage payment methods',
    },
    addresses: { icon: Contact, label: 'Offer to fill addresses', button: 'Manage addresses' },
  }

function FillExclusions({
  profile,
  section,
  items,
}: Pick<SectionProps, 'profile'> & { section: FillCategory; items: ExtensionInfo[] }) {
  const [shown, show] = useState(50)
  const sites: { site: string; controller?: ExtensionInfo }[] = []
  function add(blocks?: FillBlocks, controller?: ExtensionInfo) {
    for (const [site, keys] of Object.entries(blocks ?? {}))
      if (Array.isArray(keys) && keys.includes(section)) sites.push({ site, controller })
  }
  add(profile.fillBlocks)
  for (const item of items) {
    const rules = !item.disabled && item.privacySettings?.autofillSettings
    if (rules && rules.length) add(extensionFillBlocks(rules), item)
  }
  sites.sort((a, b) => a.site.localeCompare(b.site))
  if (!sites.length) return null
  const label =
    section === 'addresses'
      ? 'Sites blocked from address autofill'
      : 'Sites blocked from payment autofill'
  return (
    <div role="group" aria-label={label}>
      <Row label={label} />
      {sites.slice(0, shown).map(({ site, controller }) => (
        <div key={(controller?.id ?? '') + ':' + site} className="ws-exception">
          <span className="ws-exception-site">
            <SiteListIcon profileId={profile.id} site={site.includes('*') ? undefined : site} />
            <span className="ws-name">
              <bdi dir="ltr" title={site}>
                {site === '*' ? 'All sites' : site}
              </bdi>
            </span>
          </span>
          {controller ? (
            <ExtensionIndicator label={'Controlled by ' + controller.name} name={controller.name} />
          ) : (
            <button
              className="ws-round"
              aria-label={'Remove ' + (site === '*' ? 'all sites rule' : site)}
              onClick={() => editProfile(profile.id, (p) => removeFillBlock(p, site, section))}
            >
              <SiteIcon name="cr:delete" />
            </button>
          )}
        </div>
      ))}
      {sites.length > shown && (
        <Row label={shown + ' of ' + sites.length + ' sites'}>
          <button className="ws-button" onClick={() => show(shown + 50)}>
            Show more
          </button>
        </Row>
      )}
    </div>
  )
}

export function ProfileSettings(props: SectionProps & { pageId: string }) {
  const { profile: p, route, go, pageId } = props
  const { items } = useExtensions(p.id, route === 'addresses' || route === 'payments', true)
  if (route === 'manageProfile') return <CustomizeProfile {...props} />
  if (route === 'autofill')
    return (
      <Group title={settingsPages.autofill}>
        {(Object.keys(options) as (keyof typeof options)[]).map((key) => (
          <Jump key={key} label={settingsPages[key]} action={() => go(key)} icon={options[key].icon} />
        ))}
      </Group>
    )
  if (route !== 'passwords' && route !== 'payments' && route !== 'addresses') return null
  const section = savedSections[route]
  const field = fillSetting(section)
  const controller = field && items.find((item) => item.privacyRestrictions?.includes(field))
  const { icon, button, label } = options[route]
  async function open() {
    if (!(await request('openSettingsManager', pageId))) toast('Select this tab to manage saved data.')
  }
  return (
    <>
      <Switch
        label={label}
        detail="Right-click a field on an HTTPS page to choose what to fill."
        value={!controller && !p.disabledFill?.includes(section)}
        disabled={!!controller}
        enforcedBy={controller?.name}
        change={(enabled) =>
          editProfile(p.id, (q) => {
            const disabled = new Set(q.disabledFill)
            if (enabled) disabled.delete(section)
            else disabled.add(section)
            if (disabled.size) q.disabledFill = [...disabled]
            else delete q.disabledFill
          })
        }
      />
      <Row label={p.name} detail="Saved on this device in a separate, protected window." icon={icon}>
        <button className="ws-button main" onClick={() => void open().catch(notifyError)}>
          {button}
        </button>
      </Row>
      {section !== 'passwords' && <FillExclusions profile={p} section={section} items={items} />}
    </>
  )
}
