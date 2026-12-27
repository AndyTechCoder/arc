import { ipcRenderer } from 'electron'
import type { LinkMessage } from '../shared/bridge'
import { nativeGuest, sendGuestMessage } from './guestMessage'

// Ask Chromium to navigate from the clicked document. A detached anchor
// carries its document's response policy and this link's explicit overrides.
// It does not dispatch another click through the site's event handlers.
export function followInChild(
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
    !['peek', 'foreground', 'background', 'split'].includes(where)
  )
    return false
  const link = document.createElement('a')
  link.href = href
  if (!/^https?:$/.test(link.protocol) || link.username || link.password) return false
  link.target = '_blank'
  link.rel = source?.rel.toLowerCase().split(/\s+/).includes('noreferrer')
    ? 'noopener noreferrer'
    : 'noopener'
  if (source?.referrerPolicy) link.referrerPolicy = source.referrerPolicy
  ipcRenderer.send('arc:child-link', link.href, rect, where, menuKey)
  link.click()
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
      const node = event
        .composedPath()
        .find((element) => element instanceof HTMLAnchorElement || element instanceof HTMLAreaElement)
      if (node instanceof HTMLAnchorElement || node instanceof HTMLAreaElement)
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
    if (!visible || (where !== 'background' && where !== 'split')) return
    if (
      source?.href === url &&
      source.page === location.href &&
      (where !== 'split' || canSplit) &&
      followInChild(url, where, undefined, source, key)
    )
      return
    sendGuestMessage('link', { url, where })
  })
}
