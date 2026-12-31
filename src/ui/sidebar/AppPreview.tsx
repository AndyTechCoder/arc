import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { Video } from 'lucide-react'
import {
  eventLanes,
  hourLabel,
  calendarHours,
  meetingTime,
  nextMeeting,
  type CalendarEvent,
} from '../../shared/calendar'
import { chooseCalendar, liveMenu, useCalendar, useJoinMeeting } from './liveCalendar'
import type { Tab } from '../../shared/types'
import {
  appCardFrame,
  letterAge,
  previewApps,
  previewTarget,
  type PreviewSource,
  type PreviewQuery,
  type MailResult,
} from '../../shared/appPreview'
import { current, dismiss, get, request, useUI, type Panel } from '../store'
import { focusTab, openURL } from '../browser/navigation'

type AppPanel = Extract<Panel, { kind: 'appPreview' }>
export type CardTarget = PreviewQuery & { source: PreviewSource }

export function AppPreview({ panel }: { panel: AppPanel }) {
  const { id } = panel
  const s = useUI()
  const { profile, tab } = current(s)
  const profileId = profile.id
  const pinned =
    s.focused &&
    s.options.mode === 'browser' &&
    tab?.id !== id &&
    previewTarget(s.data, s.spaceId, { id, profileId })
  const item = s.data.items[id]
  const canHover =
    item?.kind === 'tab' && item.calendar?.enabled !== false && item.calendar?.hover !== false
  const source = pinned && (pinned.source.kind === 'mail' || canHover) ? pinned.source : undefined
  useEffect(() => {
    if (!source && get().panel === panel) dismiss()
  }, [source?.base, panel])
  useEffect(
    () =>
      window.arc.on('historyChanged', (id) => {
        if (id === profileId && get().panel === panel) dismiss()
      }),
    [profileId, panel],
  )
  if (!source || !pinned) return null
  const { page } = pinned
  const key = [profileId, source.base, id, page.id]
  if (source.kind === 'calendar')
    return <CalendarPreview key={JSON.stringify(key)} source={source} id={id} profileId={profileId} />
  // Outlook reads a rendered inbox. A history replacement can switch
  // account slots without replacing the document or ending this hover.
  // Drop both the current rows and any outstanding read on navigation.
  // The Gmail feed uses the fixed pin, independent of the loaded page.
  const guest = s.awake[page.id]
  const inbox =
    source.app === 'outlookMailPreview'
      ? [page.url, guest?.guestId, guest?.loadStart, guest?.loading]
      : undefined
  return (
    <MailPreview key={JSON.stringify([...key, inbox])} source={source} id={id} profileId={profileId} />
  )
}

export function AppCard({
  height,
  label,
  className,
  children,
}: {
  height: number
  label: string
  className: string
  children: ReactNode
}) {
  const s = useUI()
  const root = document.querySelector<HTMLElement>('.sidebar')
  const right = root?.getBoundingClientRect().right ?? s.layout.sidebarWidth
  const center = s.anchor ? s.anchor.y + s.anchor.height / 2 : innerHeight / 2
  const tile =
    s.panel?.kind === 'appPreview' && current(s).profile.favorites.includes(s.panel.id)
      ? s.anchor
      : undefined
  return (
    <div
      className={'tab-preview app-preview ' + className}
      data-favorite={tile ? '' : undefined}
      style={appCardFrame(right, center, height, innerWidth, innerHeight, tile)}
      role="dialog"
      aria-label={label}
    >
      {children}
    </div>
  )
}

export function openFromPreview(url: string, e: MouseEvent) {
  dismiss()
  const background = e.metaKey || e.ctrlKey || e.button === 1
  openURL(url, { background, axis: e.altKey && !background ? 'horizontal' : undefined })
}

export function PreviewAction({
  label,
  url,
  children,
}: {
  label: string
  url: string
  children?: ReactNode
}) {
  return (
    <button
      className="preview-action"
      aria-label={label}
      title={label}
      onClick={(e) => openFromPreview(url, e)}
      onAuxClick={(e) => {
        if (e.button === 1) openFromPreview(url, e)
      }}
    >
      {children ?? (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            fill="currentColor"
            d="M2.04 6.75h4.21V2.585a0.95 0.95 0 0 1 1.9 0v4.165h4.21a0.95 0.95 0 0 1 0 1.9H8.15v4.165a0.95 0.95 0 0 1-1.9 0V8.65H2.04a0.95 0.95 0 0 1 0-1.9Z"
          />
        </svg>
      )}
    </button>
  )
}

function MailPreview({ id, profileId, source }: CardTarget) {
  const [data, setData] = useState<MailResult>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let closed = false
    let next: number | undefined
    async function refresh() {
      const value = await request('mailPreview', { id, profileId }).catch(() => ({
        error: 'open' as const,
      }))
      if (closed) return
      setNow(Date.now())
      setData(value)
      next = window.setTimeout(refresh, 30000)
    }
    void refresh()
    const clock = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      closed = true
      clearInterval(clock)
      clearTimeout(next)
    }
  }, [id, profileId])
  if (!data || data.error === 'unavailable') return null
  const letters = data.letters
  const name = previewApps[source.app]
  const height = letters?.length ? Math.min(270, letters.length * 85 - 1) : 62
  return (
    <AppCard className="mail-preview" label={name + ' Preview'} height={height}>
      {!letters?.length ? (
        <button
          className="mail-empty"
          onClick={() => {
            dismiss()
            focusTab(id)
          }}
        >
          {data.error ? (
            'Open ' + name
          ) : (
            <span>
              No unread emails, you can exhale!
              <span className="mail-leaf">🍃</span>
            </span>
          )}
        </button>
      ) : (
        <>
          <div className="mail-rows">
            {letters.map((letter, index) => (
              <button
                className="mail-letter"
                key={letter.href + ':' + index}
                onClick={(e) => openFromPreview(letter.href, e)}
                onAuxClick={(e) => {
                  if (e.button === 1) openFromPreview(letter.href, e)
                }}
              >
                <span>
                  <strong className="truncate" dir="auto">
                    {letter.sender}
                  </strong>
                  {letter.date > 0 && (
                    <time title={new Date(letter.date).toLocaleString()}>
                      {letterAge(letter.date, now)}
                    </time>
                  )}
                </span>
                <span className="truncate" dir="auto">
                  {letter.subject}
                </span>
                <small dir="auto">{letter.summary}</small>
              </button>
            ))}
          </div>
          <PreviewAction url={source.compose} label="Compose Email" />
        </>
      )}
    </AppCard>
  )
}
function timeText(at: number) {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

async function openGear(e: MouseEvent, id: string) {
  const card = e.currentTarget.closest<HTMLElement>('.tab-preview')
  if (!card) return
  const panel = get().panel
  const entries = liveMenu(id, true)
  if (!entries.length) return
  card.dataset.menu = '1'
  try {
    const action = await request('menu', { items: entries })
    if (action && get().panel === panel) chooseCalendar(id, action)
  } finally {
    delete card.dataset.menu
    if (
      get().panel === panel &&
      !card.matches(':hover') &&
      !document.querySelector('.sidebar [data-item]:hover')
    )
      dismiss()
  }
}

function CalendarPreview({ id, source }: CardTarget) {
  const { card, now } = useCalendar(id)
  const name = previewApps[source.app]
  if (!card) return null
  return (
    <AppCard className="calendar-preview" label={name + ' Preview'} height={255}>
      {card.events ? (
        <Timeline id={id} now={now} events={card.events} root={source.root} />
      ) : (
        <button
          className="calendar-unavailable"
          onClick={() => {
            dismiss()
            focusTab(id)
          }}
        >
          <strong>Failed to update</strong>
          <span>Open {name}</span>
        </button>
      )}
      <button
        className="preview-action calendar-gear"
        aria-label="Calendar Settings"
        onClick={(e) => void openGear(e, id)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
          <g transform="translate(8.875 9.125)">
            <path
              fillRule="evenodd"
              d="M-5.95 0a5.95 5.95 0 1 0 11.9 0a5.95 5.95 0 1 0-11.9 0M-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0"
            />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
              <path
                key={angle}
                transform={'rotate(' + angle + ')'}
                d="M-2.05-5.2-1.63-7.1A1.01 1.01 0 0 1-.64-7.89H.64A1.01 1.01 0 0 1 1.63-7.1L2.05-5.2Z"
              />
            ))}
          </g>
        </svg>
      </button>
      <PreviewAction url={source.compose} label="New Event" />
    </AppCard>
  )
}

const hour = 3600000
const gridInset = 12
function Timeline({
  id,
  now,
  events,
  root,
}: {
  id: string
  now: number
  events: CalendarEvent[]
  root: string
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const first = new Date(now).setHours(0, 0, 0, 0)
  const last = new Date(now).setHours(24, 0, 0, 0)
  const range = (last - first) / hour + 6
  const ticks = useMemo(() => calendarHours(first, last + 6 * hour), [first, last])
  useLayoutEffect(() => {
    const el = scroll.current
    const now = Date.now()
    const anchor = ticks.findLast((time) => time.getTime() <= now)?.getTime() ?? first
    if (el) el.scrollTop = ((anchor - first) / hour) * 42
  }, [first, ticks])
  const offset = (stamp: number) => gridInset + (42 * (stamp - first)) / hour
  return (
    <div className="calendar-scroll" ref={scroll}>
      <div className="calendar-timeline" style={{ height: range * 42 + gridInset }}>
        {ticks.map((time) => {
          return (
            <div className="calendar-hour" key={time.getTime()} style={{ top: offset(time.getTime()) }}>
              <time dateTime={time.toISOString()}>{hourLabel(time)}</time>
            </div>
          )
        })}
        {eventLanes(events, first).map(({ event, lane, columns, height }, i) => {
          const label = event.title + ', ' + timeText(event.start) + ' – ' + timeText(event.end)
          const join = event.meeting
          const top = offset(Math.max(first, event.start))
          return (
            <div
              className={'calendar-block ' + event.status}
              key={event.start + ':' + i}
              style={
                {
                  top,
                  height,
                  '--event-color': event.color,
                  '--lane': lane,
                  '--columns': columns,
                } as CSSProperties
              }
            >
              <button
                className="calendar-details"
                aria-label={label}
                title={label}
                onClick={(e) => {
                  if (event.href === root) {
                    dismiss()
                    focusTab(id)
                  } else openFromPreview(event.href, e)
                }}
              >
                <span className="truncate" dir="auto">
                  {event.title}
                </span>
                {height >= 33 && (
                  <small className="truncate">
                    {event.status === 'tentative'
                      ? 'Maybe · '
                      : event.status === 'invited'
                        ? 'Invited · '
                        : ''}
                    {timeText(event.start)}
                  </small>
                )}
              </button>
              {join && (
                <button
                  aria-label={'Join ' + event.title}
                  title={new URL(join).hostname}
                  className="calendar-call"
                  onClick={(e) => openFromPreview(join, e)}
                >
                  <Video size={12} fill="currentColor" strokeWidth={1.7} />
                </button>
              )}
            </div>
          )
        })}
        <div
          className="calendar-now"
          aria-label={'Now, ' + timeText(now)}
          style={{ top: offset(now) }}
        />
      </div>
    </div>
  )
}

export function CalendarTime({ item }: { item: Tab }) {
  const { now, card } = useCalendar(item.id)
  if (!card?.events || item.calendar?.countdown === false) return null
  const event = nextMeeting(card.events, now)
  if (!event) return null
  return (
    <span className="calendar-countdown" aria-label={'Next meeting at ' + timeText(event.start)}>
      {meetingTime(event, now)}
    </span>
  )
}

export function JoinCard() {
  const { now, event } = useJoinMeeting()
  if (!event?.meeting) return null
  const meeting = event.meeting
  return (
    <div className="meeting-card">
      <div className="meeting-description">
        <strong className="truncate" dir="auto">
          {event.title}
        </strong>
        <small className="truncate">
          {event.start <= now ? 'Now' : 'In ' + meetingTime(event, now)} · {timeText(event.start)}
        </small>
      </div>
      <button
        onClick={(e) => openFromPreview(meeting, e)}
        data-tip="Join Meeting"
        data-tip-action="joinMeeting"
        aria-label="Join Meeting"
      >
        Join
      </button>
    </div>
  )
}
