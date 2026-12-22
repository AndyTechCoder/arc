import type { MouseEvent } from 'react'
import { EllipsisVertical, Link2, Unlink, X } from 'lucide-react'
import { registerHandler, registeredHandlers, removeHandler } from '../../shared/protocolHandlers'
import { request } from '../store'
import { Favicon } from '../common/Icons'
import { editProfile, Group, type SectionProps } from './Rows'

export function protocolBehavior(block?: boolean) {
  return block ? "Don't allow sites to handle protocols" : 'Sites can ask to handle protocols'
}

type Entry = ReturnType<typeof registeredHandlers>[number]
export function ProtocolHandlers({ profile }: SectionProps) {
  const handlers = registeredHandlers(profile)
  const approved = handlers.filter((h) => h.state !== 'blocked')
  const groups = [...new Set(approved.map((h) => h.scheme))].sort()
  const blocked = handlers.filter((h) => h.state === 'blocked')
  function change(item: Entry, action: string) {
    editProfile(profile.id, (p) => {
      // Native menus can outlive a choice made in another window.
      const { scheme, origin, state } = item
      const now = p.sites[origin]?.handlers?.find((h) => h.scheme === scheme)
      if (
        !now ||
        state !== now.state ||
        (state !== 'blocked' && now.state !== 'blocked' && item.url !== now.url)
      )
        return
      if (action === 'remove') removeHandler(p, origin, scheme)
      else if (action === 'default' && state === 'allowed')
        registerHandler(p, origin, scheme, item.url, true)
    })
  }
  async function menu(e: MouseEvent<HTMLButtonElement>, item: Entry) {
    const box = e.currentTarget.getBoundingClientRect()
    const action = await request('menu', {
      point: { x: box.left, y: box.bottom + 2 },
      items: [
        {
          id: 'default',
          label: 'Set as default',
          disabled: item.state === 'default' || profile.blockProtocolHandlers,
        },
        { id: 'remove', label: 'Remove' },
      ],
    })
    if (action) change(item, action)
  }
  function row(item: Entry) {
    const host = new URL(item.origin).host
    const detail =
      item.state === 'default' ? '(Default)' : item.state === 'blocked' ? item.scheme : undefined
    return (
      <div key={item.origin + ' ' + item.scheme} className="ws-row">
        <Favicon url={item.origin} />
        <span className="ws-name">
          <bdi>{host}</bdi>
          {detail && <span className="ws-detail">{detail}</span>}
        </span>
        {item.state === 'blocked' ? (
          <button
            className="ws-round"
            title="Remove"
            aria-label={'Remove ' + host + ' for ' + item.scheme}
            onClick={() => change(item, 'remove')}
          >
            <X size={18} />
          </button>
        ) : (
          <button
            className="ws-round"
            title="More actions"
            aria-label={'More actions for ' + host}
            aria-haspopup="menu"
            onClick={(e) => void menu(e, item)}
          >
            <EllipsisVertical size={18} />
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      <p className="ws-explanation">
        Sites can handle special tasks when you click on certain types of links, like creating a new
        message in your email client or adding new events to your online calendar
      </p>
      <h3>Default behavior</h3>
      <span className="ws-explanation">
        Sites automatically follow this setting when you visit them.
      </span>
      <div className="ws-radios" role="radiogroup" aria-label="Default behavior">
        {[false, true].map((block) => {
          const Icon = block ? Unlink : Link2
          return (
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
              <Icon size={20} aria-hidden />
              {protocolBehavior(block)}
            </label>
          )
        })}
      </div>
      {groups.map((scheme) => (
        <Group title={scheme} key={scheme}>
          {approved.filter((h) => h.scheme === scheme).map(row)}
        </Group>
      ))}
      {blocked.length > 0 && <Group title="Not allowed to handle protocols">{blocked.map(row)}</Group>}
    </>
  )
}
