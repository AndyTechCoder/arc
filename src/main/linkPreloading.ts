import type { Session } from 'electron'
import { getDomain } from 'tldts'
import type { Profile } from '../shared/types'
import { publicAddress, publicPreviewURL } from './publicPreview'

type Level = Profile['preloadPages']

// The connection hint has no path, referrer, cookies or HTTP request.
// Tenant boundaries (for example two different github.io sites) matter.
export function preloadOrigin(level: Level, page: string, href: string) {
  if (level !== 'standard' && level !== 'extended') return
  if (!page.startsWith('https://') || !href.startsWith('https://')) return
  const from = publicPreviewURL(page)
  const to = publicPreviewURL(href)
  if (!from || !to || from.origin === to.origin) return
  if (level === 'standard') {
    const site = (host: string) => getDomain(host, { allowPrivateDomains: true })
    const domain = site(from.hostname)
    if (!domain || domain !== site(to.hostname)) return
  }
  return to.origin
}

// Bound speculative work across all tabs and windows in one partition.
// Drop a repeated host early, including while its DNS request is pending.
const recent = new WeakMap<Session, Set<string>>()
async function prepareConnection(session: Session, origin: string, current: () => boolean) {
  if (!current()) return
  const hints = recent.get(session) ?? new Set<string>()
  if (hints.has(origin) || hints.size >= 6) return
  hints.add(origin)
  recent.set(session, hints)
  setTimeout(() => hints.delete(origin), 30000).unref()
  try {
    if ((await session.resolveProxy(origin)) !== 'DIRECT' || !current()) return
    const { endpoints } = await session.resolveHost(new URL(origin).hostname)
    if (!current() || !endpoints.length || endpoints.some(({ address }) => !publicAddress(address)))
      return
    session.preconnect({ url: origin, numSockets: 1 })
  } catch {
    // A speculative connection must never delay or fail the real navigation.
  }
}

export function linkPreloading(
  session: Session,
  selection: () => { level: Level; page: string } | undefined,
) {
  let timer: NodeJS.Timeout | undefined
  let moved = -Infinity
  let revision = 0

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    moved = -Infinity
    revision++
  }
  return {
    cancel,
    move() {
      moved = performance.now()
      // Chromium can report the old target for another frame. Require
      // the pointer to settle even when crossing a wide link slowly.
      timer?.refresh()
    },
    target(href: string) {
      // A focused link, a keyboard selection or a script changing an href
      // while the mouse is at rest is not a new pointer gesture.
      const pointer = performance.now() - moved < 200
      cancel()
      if (!pointer || !href) return
      const first = selection()
      if (!first) return
      const origin = preloadOrigin(first.level, first.page, href)
      if (!origin) return
      const ticket = revision
      const current = () => {
        if (ticket !== revision) return false
        const next = selection()
        return next?.level === first.level && next?.page === first.page
      }
      timer = setTimeout(() => {
        timer = undefined
        void prepareConnection(session, origin, current)
      }, 200)
    },
  }
}
