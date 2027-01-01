import { archivePeriod } from '../../shared/workspace'
import {
  defaultRoute,
  profileRouteOptions,
  routeChoice,
  routeTarget,
  setDefaultRoute,
} from '../../shared/arcRoutes'
import { littleShortcut, shortcutText } from '../../shared/commands'
import { textIcon } from '../../shared/symbols'
import { reviewNames } from '../../shared/reviewNames'
import { memo, useState, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, CornerDownRight, Info, Link, Lock, X } from 'lucide-react'
import type { Route } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { isMac, notifyError, patchWorkspace, request, toast, useUI } from '../store'
import { SystemSymbol } from '../common/SystemSymbol'
import { IconButton, Toggle } from '../common/Controls'
import { settings } from '../browser/actions'
import { Card, Choice, Option, preference, Row, Sheet, useSheetClose } from './Fields'

function destination(target: string) {
  patchWorkspace((d) => {
    setDefaultRoute(d.settings, target)
  })
}

function useDestinations() {
  const spaces = useUI((s) => s.data.spaces)
  const profiles = useUI((s) => s.data.profiles)
  return useMemo(() => {
    const names = new Map(reviewNames(profiles).map(({ entry, label }) => [entry.id, label]))
    return {
      spaces: reviewNames(spaces, (space) => names.get(space.profileId) ?? ''),
      regular: profileRouteOptions(profiles, spaces, false),
      little: profileRouteOptions(profiles, spaces, true),
    }
  }, [profiles, spaces])
}

function extraGroup(value: string) {
  const binding = routeTarget(value)
  if (binding.profileId) return binding.target === 'little' ? 'little' : 'regular'
  return binding.inLittleArc ? 'space' : undefined
}

const changeRoute = (id: string, attrs: Partial<Route>) =>
  patchWorkspace((d) => {
    const route = d.settings.routes.find((r) => r.id === id)
    if (route) Object.assign(route, attrs)
  })

// Editing a URL should not rebuild a native menu for every visible rule.
const Destination = memo(function Destination({
  openingGroup,
  options,
  ruleId,
  value,
}: {
  openingGroup?: ReturnType<typeof extraGroup>
  options: ReturnType<typeof useDestinations>
  ruleId?: string
  value: string
}) {
  // A route imported from Arc can have an extra destination group.
  // Keep the group while editing, even if a temporary choice is a
  // plain Space. Its members always come from the live workspace.
  const [original] = useState(() => extraGroup(value))
  const group = extraGroup(value) ?? openingGroup ?? original
  const label = ruleId ? 'Open in' : 'Default destination'
  const choose = ruleId
    ? (v: string) =>
        changeRoute(ruleId, { inLittleArc: undefined, profileId: undefined, ...routeTarget(v) })
    : destination
  return (
    <Choice label={label} value={value} onChange={choose}>
      <optgroup label="Open in Space">
        <option value="current">Most Recent Space</option>
        {options.spaces.map(({ entry: space, label }) => (
          <option value={space.id} key={space.id}>
            {(textIcon(space.icon) + ' ' + label).trim()}
          </option>
        ))}
      </optgroup>
      <hr />
      <option value="little">Little Arc</option>
      {(group === 'regular' || group === 'little') && (
        <optgroup label={group === 'little' ? 'Little Arc with Profile' : 'Open in Profile'}>
          {options[group].map((option) => (
            <option value={option.value} key={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </optgroup>
      )}
      {group === 'space' && (
        <optgroup label="Little Arc using the Profile in">
          {options.spaces.map(({ entry: space, label }) => (
            <option value={routeChoice(space.id, true)} key={space.id}>
              Little Arc · {label}
            </option>
          ))}
        </optgroup>
      )}
    </Choice>
  )
})

// The same 76-point step sets the distance between rules and fills
// the gaps. Keep both ends for Tab from the header and footer, plus
// the focused rule and its neighbours for typing after a scroll.
const ruleHeight = 76
function useRouteRows(routes: Route[], list: RefObject<HTMLDivElement | null>) {
  const [focus, setFocus] = useState<string>()
  const [top, setTop] = useState(0)
  const [height, setHeight] = useState(327)
  const large = routes.length > 30
  useLayoutEffect(() => {
    if (!large) return
    const box = list.current!
    const read = () => {
      setTop(Math.floor(box.scrollTop / ruleHeight))
      setHeight(box.clientHeight)
    }
    const observer = new ResizeObserver(read)
    observer.observe(box)
    box.addEventListener('scroll', read)
    read()
    return () => {
      observer.disconnect()
      box.removeEventListener('scroll', read)
    }
  }, [large, list])
  const first = top - 4,
    end = top + Math.ceil(height / ruleHeight) + 4
  const editing = focus ? routes.findIndex((route) => route.id === focus) : -1
  const rows = []
  let next = 0
  for (let i = 0; i < routes.length; i++) {
    if (large && i > 0 && i < routes.length - 1 && (i < first || i >= end) && Math.abs(editing - i) > 1)
      continue
    rows.push({ rule: routes[i], i, gap: (i - next) * ruleHeight })
    next = i + 1
  }
  return { rows, setFocus }
}

function AirTrafficControl() {
  const options = useDestinations()
  const prefs = useUI((s) => s.data.settings)
  const close = useSheetClose(() => settings('Links'))
  const list = useRef<HTMLDivElement>(null)
  const create = useRef<HTMLButtonElement>(null)
  const pending = useRef<string | null>(null)
  const { rows, setFocus } = useRouteRows(prefs.routes, list)
  // Scrolling can unmount a menu after its user picked a plain Space.
  // Keep the imported menu group until this sheet closes.
  const [groups] = useState(
    () =>
      new Map<string, ReturnType<typeof extraGroup>>(
        prefs.routes.map((rule) => [
          rule.id,
          extraGroup(routeChoice(rule.target, rule.inLittleArc, rule.profileId)),
        ]),
      ),
  )
  useLayoutEffect(() => {
    const id = pending.current
    if (!id) return
    pending.current = null
    const row = list.current?.querySelector<HTMLElement>('[data-route="' + CSS.escape(id) + '"]')
    if (!row) return
    if (!row.contains(document.activeElement)) row.querySelector('input')?.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }, [prefs.routes])
  const add = () => {
    const id = uid()
    pending.current = id
    patchWorkspace((d) => {
      d.settings.routes.push({ id, match: 'contains', pattern: '', target: 'current' })
    })
  }
  const remove = (i: number, keyboard: boolean) => {
    // Removing the focused button otherwise strands keyboard focus
    // outside the route list. Keep the pointer's scroll position alone.
    if (keyboard) {
      const next = prefs.routes[i + 1] ?? prefs.routes[i - 1]
      if (next) {
        pending.current = next.id
        setFocus(next.id)
      } else create.current?.focus({ preventScroll: true })
    }
    preference(
      'routes',
      prefs.routes.filter((r) => r.id !== prefs.routes[i].id),
    )
  }
  const move = (i: number, step: number) => {
    pending.current = prefs.routes[i].id
    patchWorkspace((d) => {
      const routes = d.settings.routes
      routes.splice(i + step, 0, ...routes.splice(i, 1))
    })
  }
  return (
    <Sheet title="Air Traffic Control" close={close} width={508} className="traffic-sheet">
      <div className="route-header">
        <button ref={create} className="pref-button" onClick={add}>
          New Route
        </button>
        <IconButton label="Close Air Traffic Control" onClick={close}>
          <SystemSymbol name="settingsRouteClose">
            <X size={22} strokeWidth={1.65} />
          </SystemSymbol>
        </IconButton>
      </div>
      <div
        className="route-list"
        ref={list}
        role={prefs.routes.length ? 'list' : undefined}
        aria-label={prefs.routes.length ? 'Routes' : undefined}
      >
        {!prefs.routes.length && (
          <div className="pref-none">Add a route to send matching links to a Space.</div>
        )}
        {rows.map(({ rule, i, gap }) => (
          <div
            key={rule.id}
            className="route-row"
            data-route={rule.id}
            role="listitem"
            aria-posinset={i + 1}
            aria-setsize={prefs.routes.length}
            style={{ height: ruleHeight, marginTop: gap }}
            onFocusCapture={() => setFocus(rule.id)}
          >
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
                <i>
                  <SystemSymbol name="settingsRouteLink">
                    <Link size={17} />
                  </SystemSymbol>
                </i>
                <span>URL</span>
              </span>
              <Choice
                label="Match type"
                value={rule.match}
                onChange={(v) => changeRoute(rule.id, { match: v as Route['match'] })}
              >
                <option value="equals">Is equal to</option>
                <option value="contains">Contains</option>
                {!['equals', 'contains'].includes(rule.match) && (
                  <option value={rule.match}>{rule.match}</option>
                )}
              </Choice>
              <input
                aria-label="Route pattern"
                value={rule.pattern}
                spellCheck={false}
                maxLength={2048}
                placeholder="arc.net"
                onChange={(e) => changeRoute(rule.id, { pattern: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
                }}
              />
              <IconButton label="Delete Route" onClick={(event) => remove(i, event.detail === 0)}>
                <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
                  <path
                    fillRule="evenodd"
                    fill="currentColor"
                    d="M6.5 0a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13ZM3.8 6a.55.55 0 0 0 0 1.1h5.4a.55.55 0 0 0 0-1.1Z"
                  />
                </svg>
              </IconButton>
            </div>
            <div>
              <span>
                <i>
                  <SystemSymbol name="settingsRouteOpen">
                    <CornerDownRight size={16} />
                  </SystemSymbol>
                </i>
                <span>Open in</span>
              </span>
              <Destination
                options={options}
                openingGroup={groups.get(rule.id)}
                ruleId={rule.id}
                value={routeChoice(rule.target, rule.inLittleArc, rule.profileId)}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="route-default">
        <span>Default</span>
        <Destination options={options} value={defaultRoute(prefs)} />
      </div>
    </Sheet>
  )
}

// Keep the period fractional through the last crest. Repeating a raster mask
// rounded to 17 pt shifts the last trough by almost four points.
const edge =
  'path("M0 0 V131 H1.7 ' + 'c4.228 0 4.228 4 8.456 4 s4.228 -4 8.456 -4 '.repeat(41) + 'V0Z")'

export function Links() {
  const prefs = useUI((s) => s.data.settings)
  const section = useUI((s) => s.settingsSection)
  const [pending, setPending] = useState(false)
  const shortcut = littleShortcut(prefs.shortcuts, isMac())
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
      <div className="pref-hero links-hero" style={{ clipPath: edge }} aria-hidden>
        <div className="little-illustration">
          <div className="hero-lights">
            <i />
            <i />
            <i />
          </div>
          <div className="hero-address">
            <span>
              <b>☻</b> Work
            </span>
            <Lock size={6} fill="currentColor" /> arc.net
          </div>
          <div className="hero-open">
            Open in <strong>Work</strong>
            <span>⌘O</span>
            <ChevronDown size={9} />
          </div>
          <div className="hero-page" />
        </div>
      </div>
      <p>
        Little Arc is a smaller, simpler Arc window. It’s perfect for quick lookups and reading funny
        tweets your friends send you.
      </p>
      <Card>
        <Row
          short
          label={
            shortcut
              ? 'Open Little Arc when I press ' + shortcutText(shortcut, isMac()) + ' in any app'
              : 'Assign a Little Arc shortcut with a modifier key to use it in any app'
          }
        >
          <Toggle
            label="Enable global Little Arc shortcut"
            disabled={pending || !shortcut}
            checked={!!shortcut && prefs.globalLittle}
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
        <Row label="Archive Little Arcs after:">
          <Choice
            label="Archive Little Arcs after"
            value={prefs.littleArchiveHours}
            onChange={(v) => preference('littleArchiveHours', Number(v))}
          >
            {![0, 0.5, 1, 6, 12, 24].includes(prefs.littleArchiveHours) && (
              <option value={prefs.littleArchiveHours}>{archivePeriod(prefs.littleArchiveHours)}</option>
            )}
            <option value="0.5">30 minutes</option>
            <option value="1">1 hour</option>
            <option value="6">6 hours (default)</option>
            <option value="12">12 hours</option>
            <option value="24">24 hours</option>
            <option value="0">Never</option>
          </Choice>
        </Row>
      </Card>
      <hr />
      <p>
        Peek is a way to preview a link without opening a new tab. It’s perfect for quickly looking at a
        link from an email, news article, or tweet.
      </p>
      <Card>
        <Option name="shiftPeek" label="Open a Peek window when clicking on links with Shift held" />
        <Option
          name="peek"
          label="Open a Peek window when clicking on links to other sites"
          help="Note: This only affects Favorites and Pinned tabs"
        />
      </Card>
      <hr />
      <Card>
        <div className="pref-field traffic-intro">
          <span className="pref-name">
            Choose where links open inside Arc.{' '}
            <Info
              size={14}
              aria-label="The first matching route determines where a link opens."
              data-tip="The first matching route determines where a link opens."
            />
          </span>
          <button className="pref-button" onClick={() => settings('Links/Routes')}>
            Air Traffic Control…
          </button>
        </div>
      </Card>
      {section === 'Links/Routes' && <AirTrafficControl />}
    </>
  )
}
