import type { WindowContext } from './windows'
import { previewGuest } from './ownership'
import { profileSession } from './sessions'
import { recentTarget, type RecentQuery } from '../shared/preview'
import { previewSource, previewTarget, type PreviewQuery, type MailResult } from '../shared/appPreview'
import { atomMail, mailbox, type MailSummary } from '../shared/mailPreview'
import { calendarEvents, calendarRange, type CalendarRow, type CalendarResult } from '../shared/calendar'
import { tabById } from '../shared/workspace'
import { limitedBody } from '../shared/linkMetadata'

// Accept a tab ID, never an endpoint, from the shell. Recheck consent,
// Profile and home address after any asynchronous work.
export async function recentPreview(ctx: WindowContext, query: RecentQuery) {
  const valid = () =>
    ctx.options.mode === 'browser' &&
    !ctx.window.isDestroyed() &&
    recentTarget(ctx.store.data, ctx.state.spaceId, query)
  const address = valid()
  if (!address) return []
  const rows = await ctx.library.search(ctx.window.id, {
    profileId: query.profileId,
    recent: query.service,
  })
  return address === valid() ? rows : []
}

// These readers run in the loaded document. An account picker or view
// transition can leave an entire previous inbox or grid in the layout.
// A transparent ancestor still gives every descendant a client rectangle.
function renderedPreviewElement(el: Element) {
  return (
    !el.closest('[hidden],[aria-hidden=true i]') &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
}

export function previewContext(ctx: WindowContext, query: PreviewQuery) {
  function current() {
    if (ctx.options.mode !== 'browser' || ctx.window.isDestroyed()) return
    const data = ctx.store.data
    const pinned = previewTarget(data, ctx.state.spaceId, query)
    if (pinned?.source.kind === 'calendar' && tabById(data, query.id)?.calendar?.enabled === false)
      return
    return pinned
  }
  const item = current()
  if (!item) return
  const { source, page } = item
  const valid = () => {
    const target = current()
    return (
      target?.page.id === page.id &&
      target.source.app === source.app &&
      target.source.base === source.base
    )
  }
  const session = profileSession(ctx, query.profileId)
  function surface() {
    const guest = previewGuest(ctx, page.id, query.profileId)
    if (!guest || guest.session !== session || !valid()) return
    const loaded = previewSource(guest.getURL())
    if (loaded?.app !== source.app || loaded.base !== source.base) return
    return guest
  }
  async function read<T>(
    inspect: (rendered: typeof renderedPreviewElement, range: RegExp) => T,
  ): Promise<T | undefined> {
    const guest = surface()
    if (!guest || guest.isLoadingMainFrame()) return
    const frame = guest.mainFrame
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([
        guest.executeJavaScriptInIsolatedWorld(410, [
          // Only browser-owned functions and a constant expression cross
          // this boundary. The document contributes no executable text.
          {
            code:
              '(' +
              inspect.toString() +
              ')(' +
              renderedPreviewElement.toString() +
              ',' +
              calendarRange.toString() +
              ')',
          },
        ]),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), 1800)
        }),
      ])
      if (surface() === guest && frame === guest.mainFrame) return result
    } catch {
      // An unloaded or navigating Favorite will be retried on next hover.
    } finally {
      clearTimeout(timer)
    }
    return undefined
  }
  return { source, session, valid, read }
}

// Runs only in a verified mail document, in its own isolated world.
// Read the rows the service has rendered. Do not inspect its account
// storage, read the message body or open messages to mark them as read.
function readInbox(rendered: typeof renderedPreviewElement): MailSummary[] | undefined {
  const gmail = location.hostname === 'mail.google.com'
  if (gmail) {
    if (location.hash && !/^#(?:inbox|category\/primary)(?:$|\/p\d+$)/.test(location.hash)) return
  } else if (!/^\/mail(?:\/\d{1,2})?(?:\/?$|\/inbox(?:\/|$))/i.test(location.pathname)) return

  // Outlook also uses listboxes for contacts and search suggestions.
  // Prefer a mail region. A generic list needs an actual message row.
  const first = (selector: string, child?: string) =>
    Array.from(document.querySelectorAll(selector))
      .slice(0, 40)
      .find((el) => rendered(el) && (!child || el.querySelector(child)))
  const list = gmail
    ? first('[role=main]')
    : (first('[data-app-section=MailList],[aria-label="Message list" i]') ??
      first(
        '[role=listbox]',
        '[data-convid],[data-itemid],[data-automationid="subject"],[data-is-unread],[data-unread],[data-testid="Sender"],[data-empty-state]',
      ))
  if (!list) return
  const letters: MailSummary[] = []
  const rows = list.querySelectorAll<HTMLElement>(
    gmail ? 'tr.zA, tr[role=row]' : '[role=option],[data-convid],[data-itemid]',
  )
  if (!rows.length && !list.querySelector('[data-empty-state],.TC')) return
  for (const row of Array.from(rows).slice(0, 250)) {
    if (!rendered(row)) continue
    const label = row.getAttribute('aria-label') || ''
    if (row.matches('[data-is-unread=false],[data-unread=false]')) continue
    const unread = gmail
      ? row.matches('.zE,[data-is-unread=true]')
      : row.matches('[data-is-unread=true],[data-unread=true]') ||
        (!row.querySelector('[aria-label="Mark as unread" i],[title="Mark as unread" i]') &&
          (!!row.querySelector(
            '[aria-label="Mark as read" i],[title="Mark as read" i],[data-icon-name="MailUnread"]',
          ) ||
            /(?:^|[,;])\s*unread\b/i.test(label)))
    if (!unread) continue
    const visible = <T extends HTMLElement = HTMLElement>(selector: string) =>
      Array.from(row.querySelectorAll<T>(selector)).slice(0, 12).find(rendered)
    const text = (selector: string) => visible(selector)?.innerText?.trim().slice(0, 512)
    const time = visible('time,[data-received],td.xW span[title],[data-testid="ReceivedTime"]')
    const thread = row.querySelector('[data-legacy-thread-id],[data-thread-id]')
    const id =
      thread?.getAttribute('data-legacy-thread-id') ||
      thread?.getAttribute('data-thread-id') ||
      row.getAttribute('data-convid') ||
      row.getAttribute('data-itemid')
    const href = visible<HTMLAnchorElement>('a[href]')?.href
    const date =
      time?.getAttribute('datetime') ||
      time?.getAttribute('data-received') ||
      time?.getAttribute('title') ||
      time?.textContent
    const sender = text(
      '.yW [email],[email],[data-testid="Sender"],[data-automationid="sender"],[data-sender],[title*="@"]',
    )
    const subject =
      text('.bog,[data-testid="Subject"],[data-automationid="subject"],[data-subject]') ||
      label.replace(/^unread[:,]?\s*/i, '').slice(0, 256)
    const summary = text(
      '.y2,[data-testid="Preview"],[data-automationid="preview"],[data-preview]',
    )?.replace(/^[-–]\s*/, '')
    letters.push({
      sender,
      subject,
      summary,
      date: date?.slice(0, 64),
      id: id?.slice(0, 768),
      href: href?.slice(0, 2048),
    })
    if (letters.length === 25) break
  }
  return letters
}

export async function mailPreview(ctx: WindowContext, query: PreviewQuery): Promise<MailResult> {
  const target = previewContext(ctx, query)
  if (target?.source.kind !== 'mail') return { error: 'unavailable' }
  const { session, source, valid, read } = target
  if (source.app === 'gmailPreview') {
    try {
      const response = await session.fetch(source.base + 'feed/atom', {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(4500),
        headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
      })
      const body = await limitedBody(response, 1024 * 1024)
      if (!valid()) return { error: 'unavailable' }
      const letters = body && atomMail(source, new TextDecoder().decode(body))
      if (letters) return { letters }
    } catch {
      // Some Google accounts have no Atom feed. Try the live inbox.
    }
  }
  const rows = await read(readInbox)
  if (!rows || !valid()) return { error: 'open' }
  return { letters: mailbox(source, rows) }
}

// Rendered event blocks only. This code runs in the tab's isolated world,
// without the site's JS globals, tokens, local storage or sign-in headers.
function readCalendar(
  rendered: typeof renderedPreviewElement,
  range: RegExp,
): CalendarRow[] | undefined {
  const selectors =
    '[data-eventid],[data-event-id],[data-calendar-event],[data-itemid],[data-start][data-end],[data-start-time][data-end-time],[data-automationid="calendarEvent"],[role=button][aria-label]'
  const blocks = document.querySelectorAll<HTMLElement>(selectors)
  const calendar = Array.from(
    document.querySelectorAll(
      '[role=main] [role=grid],[role=grid][aria-label*="calendar" i],[data-calendar-view],[data-app-section="CalendarView"]',
    ),
  )
    .slice(0, 40)
    .some(rendered)
  const events: CalendarRow[] = []
  for (const el of Array.from(blocks).slice(0, 1500)) {
    if (!rendered(el)) continue
    const first = (selector: string) =>
      Array.from(el.querySelectorAll<HTMLElement>(selector)).slice(0, 12).find(rendered)
    const aria =
      el.getAttribute('aria-label') ||
      first('[aria-label]')?.getAttribute('aria-label') ||
      el.getAttribute('title')
    const label = aria?.slice(0, 1200) || el.innerText?.trim().slice(0, 1200)
    const ds = el.dataset
    const date = el.closest<HTMLElement>('[data-datekey],[data-date],[data-day]')?.dataset
    const clock = el.querySelectorAll('time[datetime]')
    const start = ds.start || ds.startTime || ds.eventStart || clock[0]?.getAttribute('datetime')
    const end = ds.end || ds.endTime || ds.eventEnd || clock[1]?.getAttribute('datetime')
    if (!(start && end) && (!label || !range.test(label))) continue
    const title =
      ds.title ||
      ds.subject ||
      first('[data-event-title],.event-title,[data-testid="Subject"],.Jcb6qd,.ynRLnc')?.innerText
    const links = [
      ds.meetingUrl,
      ds.joinUrl,
      ds.hangoutLink,
      ...Array.from(el.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .slice(0, 16)
        .filter(rendered)
        .slice(0, 8)
        .map((a) => a.href),
    ]
    if (el instanceof HTMLAnchorElement) links.unshift(el.href)
    // innerText includes text hidden by an ancestor's opacity. Only
    // consider a plain URL from the accessible name or a visible node.
    const addURLs = (text: string) => {
      for (const url of text.slice(0, 1200).match(/https:\/\/[^\s<>"'()]+/gi) || [])
        links.push(url.replace(/[.,;]+$/, ''))
    }
    if (aria) addURLs(aria)
    if (/https:\/\//i.test(el.innerText?.slice(0, 1200) || '')) {
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let count = 0; count < 100 && nodes.nextNode(); count++) {
        const node = nodes.currentNode
        if (node.parentElement && rendered(node.parentElement)) addURLs(node.nodeValue || '')
      }
    }
    const bg =
      el.style.backgroundColor || el.style.borderLeftColor || getComputedStyle(el).backgroundColor
    events.push({
      language: el.closest('[lang]')?.getAttribute('lang')?.slice(0, 24),
      start: start?.slice(0, 50),
      end: end?.slice(0, 50),
      day: (date?.date || date?.datekey || date?.day)?.slice(0, 50),
      allDay: [ds.allDay, ds.allday, ds.isAllDay].some(
        (v) => v !== undefined && /^(?:true|1)?$/i.test(v),
      ),
      id: (ds.eventid || ds.eventId || ds.itemid)?.slice(0, 768),
      status: ds.status?.slice(0, 64),
      response: ds.responseStatus?.slice(0, 64),
      title: title?.slice(0, 200),
      label,
      color: (ds.color || bg)?.slice(0, 40),
      links: links.filter((v): v is string => !!v && v.length <= 4096).slice(0, 12),
    })
    if (events.length === 600) break
  }
  if (!events.length && !calendar) return
  return events
}

export async function calendarPreview(ctx: WindowContext, query: PreviewQuery): Promise<CalendarResult> {
  const target = previewContext(ctx, query)
  if (target?.source.kind !== 'calendar') return { error: 'unavailable' }
  const rows = await target.read(readCalendar)
  if (!target.valid()) return { error: 'unavailable' }
  if (!rows) return { error: 'open' }
  return { events: calendarEvents(target.source, rows) }
}
