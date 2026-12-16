import { textIcon } from '../../shared/symbols'
import { useState } from 'react'
import { ArrowDown, ArrowUp, CircleMinus, CornerDownRight, Info, Link, Plus, X } from 'lucide-react'
import type { Route } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { isMac, notifyError, patchWorkspace, request, toast, useUI } from '../store'
import { IconButton, Toggle } from '../common/Controls'
import { settings } from '../browser/actions'
import { Card, Choice, Option, preference, Row, Sheet } from './Fields'

function destination(target: string) {
  patchWorkspace((d) => {
    d.settings.littleArc = target === 'little'
    d.settings.defaultSpace = target === 'current' || target === 'little' ? undefined : target
  })
}

function Destination({
  label,
  value,
  choose,
}: {
  label: string
  value: string
  choose: (v: string) => void
}) {
  const spaces = useUI((s) => s.data.spaces)
  return (
    <Choice label={label} value={value} onChange={choose}>
      <optgroup label="Open in Space">
        <option value="current">Most Recent Space</option>
        {spaces.map((space) => (
          <option value={space.id} key={space.id}>
            {(textIcon(space.icon) + ' ' + space.name).trim()}
          </option>
        ))}
      </optgroup>
      <option value="little">Little Arc</option>
    </Choice>
  )
}

function AirTrafficControl() {
  const prefs = useUI((s) => s.data.settings)
  const close = () => settings('Links')
  const add = () =>
    patchWorkspace((d) => {
      d.settings.routes.push({ id: uid(), match: 'contains', pattern: '', target: 'current' })
    })
  const change = (id: string, attrs: Partial<Route>) =>
    patchWorkspace((d) => {
      const route = d.settings.routes.find((r) => r.id === id)
      if (route) Object.assign(route, attrs)
    })
  const move = (i: number, step: number) =>
    patchWorkspace((d) => {
      const routes = d.settings.routes
      routes.splice(i + step, 0, ...routes.splice(i, 1))
    })
  return (
    <Sheet title="Air Traffic Control" close={close} width={508} className="traffic-sheet">
      <div className="route-header">
        <button className="pref-button" onClick={add}>
          <Plus size={13} /> New Route
        </button>
        <IconButton label="Close Air Traffic Control" onClick={close}>
          <X size={15} strokeWidth={2.6} />
        </IconButton>
      </div>
      <div className="route-list">
        {!prefs.routes.length && (
          <div className="pref-none">Add a route to send matching links to a Space.</div>
        )}
        {prefs.routes.map((rule, i) => (
          <div key={rule.id} className="route-row">
            <div className="route-sort">
              <IconButton label="Move route up" disabled={!i} onClick={() => move(i, -1)}>
                <ArrowUp size={12} />
              </IconButton>
              <IconButton
                label="Move route down"
                disabled={i === prefs.routes.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={12} />
              </IconButton>
            </div>
            <div>
              <span>
                <Link size={13} />
                URL
              </span>
              <Choice
                label="Match type"
                value={rule.match}
                onChange={(v) => change(rule.id, { match: v as Route['match'] })}
              >
                <option value="equals">Is equal to</option>
                <option value="contains">Contains</option>
                {!['equals', 'contains'].includes(rule.match) && (
                  <option value={rule.match}>{rule.match}</option>
                )}
              </Choice>
              <input
                aria-label="Route pattern"
                autoFocus={!rule.pattern}
                value={rule.pattern}
                spellCheck={false}
                maxLength={2048}
                placeholder="arc.net"
                onChange={(e) => change(rule.id, { pattern: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <IconButton
                label="Delete Route"
                onClick={() =>
                  preference(
                    'routes',
                    prefs.routes.filter((r) => r.id !== rule.id),
                  )
                }
              >
                <CircleMinus size={14} />
              </IconButton>
            </div>
            <div>
              <span>
                <CornerDownRight size={14} />
                Open in
              </span>
              <Destination
                label="Open in"
                value={rule.target}
                choose={(v) => change(rule.id, { target: v })}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="route-default">
        Default
        <Destination
          label="Default destination"
          value={prefs.littleArc ? 'little' : (prefs.defaultSpace ?? 'current')}
          choose={destination}
        />
      </div>
    </Sheet>
  )
}

export function Links() {
  const prefs = useUI((s) => s.data.settings)
  const section = useUI((s) => s.settingsSection)
  const [pending, setPending] = useState(false)
  const shortcut = isMac() ? '⌥⌘N' : 'Ctrl+Alt+N'
  const global = async (v: boolean) => {
    setPending(true)
    try {
      if (await request('globalLittle', v)) preference('globalLittle', v)
      else toast('Another app is already using this shortcut.')
    } catch (e) {
      notifyError(e)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="pref-hero links-hero">
        <div>
          <div className="hero-lights">
            <i />
            <i />
            <i />
          </div>
          <div className="hero-address">arc.net</div>
          <span>Open in Arc ↗</span>
          <div className="mini-scene">
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>
      <p>
        <b>Little Arc</b> is a smaller, simpler Arc window for quick searches and opening links from
        other apps.
      </p>
      <Card>
        <Row short label={'Open Little Arc when I press ' + shortcut + ' in any app'}>
          <Toggle
            label="Enable global Little Arc shortcut"
            disabled={pending}
            checked={prefs.globalLittle}
            onChange={(v) => void global(v)}
          />
        </Row>
        <Option
          name="optionLittle"
          label={
            'Open Little Arc when clicking on links with ' + (isMac() ? '⌥⌘' : 'Ctrl+Alt') + ' held'
          }
        />
        <Row short label="Links from other apps open in Little Arc">
          <Toggle
            label="Links from other apps open in Little Arc"
            checked={prefs.littleArc}
            onChange={(v) => destination(v ? 'little' : 'current')}
          />
        </Row>
        <Row label="Archive Little Arcs after">
          <Choice
            label="Archive Little Arcs after"
            value={prefs.littleArchiveHours}
            onChange={(v) => preference('littleArchiveHours', Number(v))}
          >
            <option value="0.5">30 minutes</option>
            <option value="1">1 hour</option>
            <option value="6">6 hours</option>
            <option value="12">12 hours</option>
            <option value="24">24 hours</option>
            <option value="0">Never</option>
          </Choice>
        </Row>
      </Card>
      <hr />
      <p>
        <b>Peek</b> is a way to preview a link without opening a new tab.
      </p>
      <Card>
        <Option name="shiftPeek" label="Open a Peek when I Shift-click a link" />
        <Option
          name="peek"
          label="Open a Peek when I click a link to a different domain"
          help="This only affects Favorites and Pinned tabs"
        />
      </Card>
      <hr />
      <Card>
        <Row label="Choose where links open inside Arc.">
          <Info size={14} aria-label="The first matching route determines where a link opens." />
          <button className="pref-button" onClick={() => settings('Links/Routes')}>
            Air Traffic Control…
          </button>
        </Row>
      </Card>
      {section === 'Links/Routes' && <AirTrafficControl />}
    </>
  )
}
