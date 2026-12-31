import type { ID, Workspace } from './types'
import { activePage, locate, profileFor, spaceById, tabById } from './workspace'
import { webURL } from './urls'

export const previewApps = {
  googleCalendarPreview: 'Google Calendar',
  gmailPreview: 'Gmail',
  outlookCalendarPreview: 'Outlook Calendar',
  outlookMailPreview: 'Outlook Mail',
  notionCalendarPreview: 'Notion Calendar',
} as const
export type PreviewApp = keyof typeof previewApps
export interface PreviewSource {
  app: PreviewApp
  kind: 'mail' | 'calendar'
  base: string
  compose: string
  root: string
}
export type PreviewQuery = { id: ID; profileId: ID }
export interface Letter {
  sender: string
  subject: string
  summary: string
  date: number
  href: string
}
export interface MailResult {
  letters?: Letter[]
  error?: 'unavailable' | 'open'
}

// Never forward a pinned URL or any of its parameters into a background
// request. Preserve an explicit account slot and reject ambiguous selectors.
export function previewSource(value: string): PreviewSource | undefined {
  const url = webURL(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return
  const { hostname, origin, pathname, searchParams } = url
  const googleMail = hostname === 'mail.google.com'
  const googleCalendar = hostname === 'calendar.google.com'
  const notion = hostname === 'calendar.notion.so' || hostname === 'calendar.notion.com'
  if (googleMail || googleCalendar || notion) {
    const explicit = pathname.match(/(?:^|\/)u\/([^/]*)(?:\/|$)/)?.[1]
    const hint = searchParams.get('authuser')
    const slot = explicit ?? hint ?? '0'
    if (
      !/^(0|[1-9]\d?)$/.test(slot) ||
      (hint !== null && hint !== slot) ||
      searchParams.getAll('authuser').length > 1
    )
      return
    if (notion) {
      const root = origin + '/'
      return {
        app: 'notionCalendarPreview',
        kind: 'calendar',
        base: root,
        compose: root + 'event/create',
        root,
      }
    }
    const base = origin + (googleMail ? '/mail/u/' : '/calendar/u/') + slot + '/'
    if (googleMail) {
      if (pathname !== '/' && !/^\/mail(?:\/|$)/.test(pathname)) return
      return {
        app: 'gmailPreview',
        kind: 'mail',
        base,
        root: base + '#inbox',
        compose: base + '?view=cm&fs=1',
      }
    }
    if (pathname !== '/' && !/^\/calendar(?:\/|$)/.test(pathname)) return
    return {
      app: 'googleCalendarPreview',
      kind: 'calendar',
      base,
      root: base + 'r',
      compose: base + 'r/eventedit',
    }
  }
  if (
    ![
      'outlook.office.com',
      'outlook.office365.com',
      'outlook.live.com',
      'outlook.cloud.microsoft',
    ].includes(hostname)
  )
    return
  const group = pathname.match(/^\/(mail|calendar)(?:\/([^/]*))?(?:\/|$)/)
  if (!group) return
  const kind = group[1] === 'mail' ? 'mail' : 'calendar'
  const account = group[2]
  if (
    account &&
    !/^(?:\d{1,2}|inbox|id|view|deeplink|search|drafts|sentitems|junkemail|deleteditems|groups|options|favorites)$/i.test(
      account,
    )
  )
    return
  const slot = account && /^\d{1,2}$/.test(account) ? account : '0'
  const base = origin + '/' + kind + '/' + slot + '/'
  return {
    app: kind === 'mail' ? 'outlookMailPreview' : 'outlookCalendarPreview',
    kind,
    base,
    root: base + (kind === 'mail' ? 'inbox' : 'view/day'),
    compose: base + 'deeplink/compose',
  }
}

export function previewTarget(data: Workspace, spaceId: ID, { id, profileId }: PreviewQuery) {
  const space = spaceById(data, spaceId)
  if (space.id !== spaceId || profileFor(data, space).id !== profileId) return
  const tab = tabById(data, id)
  if (!tab || tab.pages.length !== 1) return
  const page = activePage(tab)
  const source = page.home && previewSource(page.home.url)
  if (!source || data.settings[source.app] !== true) return
  const pos = locate(data, id, space.id)
  if (pos?.spaceId !== space.id || (pos.zone !== 'favorites' && pos.zone !== 'pinned')) return
  return { source, page }
}

export function letterAge(at: number, now = Date.now()) {
  if (!at) return ''
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 60) return seconds + 's'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm'
  if (seconds < 86400) return Math.floor(seconds / 3600) + 'h'
  return Math.floor(seconds / 86400) + 'd'
}

export function appCardFrame(
  right: number,
  center: number,
  height: number,
  width: number,
  viewport: number,
  tile?: { x: number; y: number; width: number; height: number },
) {
  const w = Math.min(238, width - 36),
    h = Math.min(height, viewport - 36)
  // Both the floating Gmail card and the docked Calendar start three
  // points inside their Favorite's lower right corner. A normal pin
  // still opens beside its row. Keep the controls inside this window.
  const left = tile ? tile.x + tile.width - 3 : right + 4
  const top = tile ? tile.y + tile.height - 3 : Math.round(center - h / 2)
  return {
    width: w,
    height: h,
    left: Math.max(18, Math.min(left, width - w - 18)),
    top: Math.max(18, Math.min(top, viewport - h - 18)),
  }
}
