import { ipcRenderer } from 'electron'
import { linkIn } from './pageLink'
import type { LinkMessage } from '../shared/bridge'
import { nativeGuest, sendGuestMessage } from './guestMessage'

// Ask Chromium to navigate from the clicked document. A detached anchor
// carries its document's response policy and this link's explicit overrides.
// It does not dispatch another click through the site's event handlers.
export function followLink(
  href: string,
  where: string,
  rect: LinkMessage['rect'],
  source?: Pick<HTMLAnchorElement, 'referrerPolicy' | 'rel'>,
  menuKey?: string,
) {
  if (
    !nativeGuest ||
    window !== top ||
    !/^https?:$/.test(location.protocol) ||
    href.length > 65536 ||
    !['peek', 'foreground', 'background', 'split', 'little', 'window', 'current'].includes(where)
  )
    return false
  const link = document.createElement('a')
  link.href = href
  if (!/^https?:$/.test(link.protocol) || link.username || link.password) return false
  link.target = where === 'current' ? '_self' : '_blank'
  link.rel = source?.rel.toLowerCase().split(/\s+/).includes('noreferrer')
    ? 'noopener noreferrer'
    : 'noopener'
  if (source?.referrerPolicy) link.referrerPolicy = source.referrerPolicy
  const page = location.href
  const follow = () => {
    if (location.href !== page) link.referrerPolicy = 'no-referrer'
    if (where !== 'current') ipcRenderer.send('arc:child-link', link.href, rect, where, menuKey)
    link.click()
  }
  // Chromium consults the current event's modifiers even for a detached
  // anchor. Option-Command can then request a browser-specific disposition
  // that Electron discards. Finish this event before creating the window.
  if (where === 'little' || where === 'window' || where === 'current') setTimeout(follow, 0)
  else follow()
  return true
}

// Preserve the link's policy at the trusted context click. A later
// change to its href, rel or referrerpolicy must not expand disclosure.
export function watchMenuLinks(config: () => { visible: boolean; canSplit: boolean }) {
  if (!nativeGuest || window !== top || !/^https?:$/.test(location.protocol)) return
  let clicked: { href: string; rel: string; referrerPolicy: string; page: string } | undefined
  window.addEventListener(
    'contextmenu',
    (event) => {
      if (!event.isTrusted) return
      clicked = undefined
      const node = linkIn(event, true)
      if (node)
        clicked = {
          href: node.href,
          rel: node.rel,
          referrerPolicy: node.referrerPolicy,
          page: location.href,
        }
    },
    true,
  )
  window.addEventListener('pagehide', () => {
    clicked = undefined
  })
  ipcRenderer.on('arc:menu-link', (_event, url: string, where: string, key: string) => {
    const source = clicked
    clicked = undefined
    const { visible, canSplit } = config()
    if (!visible || !['background', 'split', 'window', 'little'].includes(where)) return
    const policy =
      source?.href === url && source.page === location.href
        ? source
        : { rel: 'noreferrer', referrerPolicy: 'no-referrer' }
    if ((where !== 'split' || canSplit) && followLink(url, where, undefined, policy, key)) return
    sendGuestMessage('link', { url, where })
  })
}
