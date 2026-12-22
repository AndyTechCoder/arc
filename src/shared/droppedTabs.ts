import type { ID, Position, Profile, Workspace } from './types'
import { fileHint, localFile } from './localFile'
import { asAddress, navigateTo, webURL } from './urls'
import { addTab, listAt, locate, MAX_FAVORITES, pageFor } from './workspace'

export const maxDroppedTabs = 32
export type DroppedDocument = { url: string; title?: string }

const invalid = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
function link(value: string) {
  if (value.length > 8192 || /[\t\r\n]/.test(value)) return
  return webURL(value)?.href
}

// Paste as New Tab accepts copied links, including Copy All Links. Never
// turn a line of unrelated clipboard text into a search or visit a partial list.
export function pastedLinks(text: string) {
  return parseText('text/plain', text)
}

// A drag can include several representations of the very same link.
// Never feed a rejected URL, a local path, or a drag's HTML to a search engine.
export function droppedText(
  format: 'text/uri-list' | 'text/x-moz-url' | 'text/plain',
  input: string,
  profile: Profile,
): DroppedDocument[] {
  return parseText(format, input, profile)
}
function parseText(
  format: 'text/uri-list' | 'text/x-moz-url' | 'text/plain',
  input: string,
  search?: Profile,
): DroppedDocument[] {
  if (!input || input.length > 131072 || invalid.test(input)) return []
  const lines = input.split(/\r\n?|\n/).map((s) => s.trim())
  if (format !== 'text/plain') {
    // Mozilla uses pairs of URL and caption. Titles come from the page
    // itself so a drag cannot present a different host as the destination.
    const values =
      format === 'text/uri-list'
        ? lines.filter((s) => s && !s.startsWith('#'))
        : lines.filter((s, i) => s && i % 2 === 0)
    if (!values.length || values.length > maxDroppedTabs) return []
    const links: DroppedDocument[] = []
    for (const value of values) {
      const url = link(value)
      if (!url) return []
      links.push({ url })
    }
    return links
  }
  const values = lines.filter(Boolean)
  if (!values.length) return []
  const addresses: DroppedDocument[] = []
  for (const value of values) {
    if (fileHint(value) || value.startsWith('//') || value.length > 8192) return []
    const address = asAddress(value)
    const url = address && link(address)
    if (url) addresses.push({ url })
    else if (address || /^[a-z][a-z0-9+.-]*\s*:/i.test(value) || /^[^\s/@]+:[^\s/@]*@/.test(value))
      return []
  }
  if (addresses.length)
    return addresses.length === values.length && addresses.length <= maxDroppedTabs ? addresses : []
  if (!search) return []
  const title = values.join(' ').replace(/\s+/g, ' ')
  if (title.length > 4096 || !title.isWellFormed()) return []
  const url = navigateTo(title, search)
  return url && webURL(url) ? [{ url, title }] : []
}

// Resolve again when the drag finishes. A file chooser or a change from
// another window may already have moved a folder, changed the Profile, or
// filled the last slot. Don't fall through to a different Space or Today.
export function insertDroppedTabs(
  data: Workspace,
  target: Position,
  profileId: ID,
  entries: DroppedDocument[],
) {
  const space = data.spaces.find((s) => s.id === target.spaceId)
  if (!space || space.profileId !== profileId) return
  const list = listAt(data, target)
  if (
    !list ||
    !entries.length ||
    entries.length > maxDroppedTabs ||
    entries.some(({ url }) => !webURL(url) && !localFile(url)) ||
    (target.zone === 'favorites' && list.length + entries.length > MAX_FAVORITES) ||
    (target.folderId && locate(data, target.folderId, space.id)?.spaceId !== space.id)
  )
    return
  const index = Math.min(target.index ?? (target.zone === 'today' ? 0 : list.length), list.length)
  return entries.map(({ url, title }, offset) =>
    addTab(data, pageFor(url, title), { ...target, index: index + offset }, false),
  )
}
