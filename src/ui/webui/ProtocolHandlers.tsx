import { useCallback, useRef, useState } from 'react'
import {
  protocolLabel,
  registerHandler,
  registeredHandlers,
  removeHandler,
} from '../../shared/protocolHandlers'
import { editProfile, type SectionProps } from './Rows'
import { SiteIcon } from './SettingsIcons'
import { SiteListIcon, SiteActionsMenu } from './SiteListControls'

export function protocolBehavior(block?: boolean) {
  return block ? "Don't allow sites to handle protocols" : 'Sites can ask to handle protocols'
}

type Entry = ReturnType<typeof registeredHandlers>[number]

function Provider({ profile, item }: { profile: SectionProps['profile']; item: Entry }) {
  const [open, show] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => show(false), [])
  const host = new URL(item.origin).host
  const detail =
    item.state === 'default'
      ? 'Default'
      : item.state === 'blocked'
        ? protocolLabel(item.scheme)
        : undefined
  function change(action: 'remove' | 'default') {
    dismiss()
    if (action === 'default') anchor.current?.focus({ preventScroll: true })
    editProfile(profile.id, (p) => {
      // A different window can change the provider while the menu is open.
      const { scheme, origin, state } = item
      const now = p.sites[origin]?.handlers?.find((h) => h.scheme === scheme)
      if (
        !now ||
        state !== now.state ||
        (state !== 'blocked' && now.state !== 'blocked' && item.url !== now.url)
      )
        return
      if (action === 'remove') removeHandler(p, origin, scheme)
      else if (!p.blockProtocolHandlers && state === 'allowed')
        registerHandler(p, origin, scheme, item.url, true)
    })
  }
  return (
    <div className="ws-row">
      <SiteListIcon profileId={profile.id} site={item.origin} />
      <span className="ws-name">
        <bdi dir="ltr" className="truncate" title={host}>
          {host}
        </bdi>
        {detail && <span className="ws-detail">{detail}</span>}
      </span>
      {item.state === 'blocked' ? (
        <button
          className="ws-round"
          title="Remove"
          aria-label={'Remove ' + host + ' for ' + item.scheme}
          onClick={() => change('remove')}
        >
          <SiteIcon name="images:clear" />
        </button>
      ) : (
        <button
          ref={anchor}
          className="ws-round"
          title="More actions"
          aria-label={'More actions for ' + host}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          <SiteIcon name="cr:more-vert" />
        </button>
      )}
      {open && anchor.current && item.state !== 'blocked' && (
        <SiteActionsMenu anchor={anchor.current} site={host} dismiss={dismiss}>
          <button
            role="menuitem"
            disabled={item.state === 'default' || profile.blockProtocolHandlers}
            onClick={() => change('default')}
          >
            Set as default
          </button>
          <button role="menuitem" onClick={() => change('remove')}>
            Remove
          </button>
        </SiteActionsMenu>
      )}
    </div>
  )
}

export function ProtocolHandlers({ profile }: SectionProps) {
  const approved = new Map<string, Entry[]>()
  const blocked: Entry[] = []
  for (const item of registeredHandlers(profile)) {
    if (item.state === 'blocked') blocked.push(item)
    else {
      const group = approved.get(item.scheme) ?? []
      if (item.state === 'default') group.unshift(item)
      else group.push(item)
      approved.set(item.scheme, group)
    }
  }
  function section(title: string, entries: Entry[]) {
    return (
      <section className="ws-handler-group" key={title}>
        <h3>{title}</h3>
        <div className="ws-saved-sites">
          {entries.map((item) => (
            <Provider
              key={item.origin + ' ' + item.scheme + (item.state === 'blocked' ? '' : ' ' + item.url)}
              profile={profile}
              item={item}
            />
          ))}
        </div>
      </section>
    )
  }
  return (
    <>
      <span className="ws-explanation">
        Sites can handle special tasks when you click on certain types of links, like creating a new
        message in your email client or adding new events to your online calendar
      </span>
      <h3>Default behavior</h3>
      <span className="ws-explanation">Sites automatically follow this setting when you visit them</span>
      <div className="ws-radios" role="radiogroup" aria-label="Default behavior" data-switch>
        {[false, true].map((block) => (
          <label className="ws-row" key={String(block)}>
            <input
              type="radio"
              name="protocol-handlers"
              checked={!!profile.blockProtocolHandlers === block}
              onChange={() =>
                editProfile(profile.id, (p) => {
                  p.blockProtocolHandlers = block
                })
              }
            />
            <span>
              <SiteIcon name={block ? 'privacy:protocol-handler-off' : 'privacy:protocol-handler'} />
              <span>{protocolBehavior(block)}</span>
            </span>
          </label>
        ))}
      </div>
      {[...approved.keys()]
        .sort()
        .map((scheme) => section(protocolLabel(scheme), approved.get(scheme)!))}
      {blocked.length > 0 && section('Not allowed to handle protocols', blocked)}
    </>
  )
}
