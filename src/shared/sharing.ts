import { readLocalTheme } from './arcFormat'
import { normalise } from './splitLayout'
import { macSymbolName, symbolName } from './symbols'
import type { Bookmark, ID, PaneLabel, Theme, Workspace } from './types'
import type { ImportItem } from './transfer'
import { cleanURL, displayURL, isShareURL, SHARE_PREFIX, webURL } from './urls'
import { MAX_PANES, paneLabel, selectionRoots } from './workspace'

export type Collection = {
  kind: 'Folder' | 'Split View' | 'Space' | 'Tabs'
  name: string
  items: ImportItem[]
  pinnedCount?: number
  theme?: Theme
  icon?: string
}

export function collectionIcon(value: unknown) {
  if (typeof value !== 'string' || !value) return
  if (symbolName(value) || macSymbolName(value)) return value
  if (value.length <= 32 && /^[\p{Emoji}\u200d\ufe0f\u20e3\u{e0020}-\u{e007f}]+$/u.test(value))
    return value
  return undefined
}

export function safeTitle(value: unknown) {
  return typeof value === 'string'
    ? value
        .replace(/[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g, ' ')
        .slice(0, 256)
        .trim()
    : ''
}
export function collectLinks(data: Workspace, ids: ID[], spaceId?: ID): Collection {
  const sp = spaceId ? data.spaces.find((s) => s.id === spaceId) : undefined
  const root = ids.length === 1 ? data.items[ids[0]] : undefined
  const kind = sp
    ? 'Space'
    : root?.kind === 'folder'
      ? 'Folder'
      : root && root.pages.length > 1
        ? 'Split View'
        : 'Tabs'
  const name = safeTitle(sp?.name ?? root?.name) || kind
  function walk(id: ID): ImportItem[] {
    const item = data.items[id]
    if (!item) return []
    if (item.kind === 'folder') {
      const children = item.children.flatMap(walk)
      return children.length ? [{ type: 'group', name: safeTitle(item.name) || 'Folder', children }] : []
    }
    // Share just web links and labels. Use a pin's destination, never a
    // different page that happened to be open inside it at the time.
    const pages = item.pages.flatMap((p) => {
      const page = p.home ?? p
      if (!webURL(page.url)) return []
      return [{ url: cleanURL(page.url), title: safeTitle(page.title) || displayURL(page.url) }]
    })
    return pages.length
      ? [
          {
            type: 'tab',
            name: safeTitle(item.name) || undefined,
            vertical: item.axis === 'vertical',
            pages,
          },
        ]
      : []
  }
  if (sp) {
    const pinned = sp.pinned.flatMap(walk)
    return { kind, name, items: [...pinned, ...sp.today.flatMap(walk)], pinnedCount: pinned.length }
  }
  return { kind, name, items: selectionRoots(data, ids).flatMap(walk) }
}

export function linksIn(items: ImportItem[]): Bookmark[] {
  return items.flatMap((item) => (item.type === 'group' ? linksIn(item.children) : item.pages))
}
export function collectionLink(collection: Collection) {
  if (!collection.items.length) return
  const json = JSON.stringify(collection)
  if (json.length > 65536) return
  const bytes = new TextEncoder().encode(json)
  if (bytes.length > 49128) return
  const payload = btoa(String.fromCharCode(...bytes))
    .replaceAll('/', '_')
    .replaceAll('+', '-')
    .replace(/=+$/, '')
  const link = SHARE_PREFIX + payload
  return readCollection(link) ? link : undefined
}

// The payload can come from anyone. Rebuild a narrow, inert tree. Do not
// pass through identifiers, cookies, paths, permissions or arbitrary keys.
export function readCollection(url: string): Collection | undefined {
  if (!url.startsWith(SHARE_PREFIX) || !isShareURL(url)) return
  try {
    const payload = url.slice(SHARE_PREFIX.length).replaceAll('_', '/').replaceAll('-', '+')
    const raw = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
    if (!['Folder', 'Split View', 'Space', 'Tabs'].includes(data?.kind)) return
    function read(entries: unknown, depth: number): ImportItem[] {
      if (!Array.isArray(entries) || depth > 32 || !entries.length) throw Error('Invalid folder')
      return entries.map((item) => {
        const name = safeTitle(item?.name)
        const icon = collectionIcon(item?.icon)
        if (item?.type === 'group')
          return {
            type: 'group',
            name: name || 'Folder',
            icon,
            children: read(item.children, depth + 1),
          }
        if (
          item?.type !== 'tab' ||
          !Array.isArray(item.pages) ||
          !item.pages.length ||
          item.pages.length > MAX_PANES
        )
          throw Error('Invalid tab')
        const pages = item.pages.map((page: Bookmark & { pane?: PaneLabel }) => {
          const url = typeof page?.url === 'string' && webURL(page.url)
          if (!url) throw Error('Invalid URL')
          const pane =
            item.pages.length > 1 &&
            page.pane &&
            paneLabel({
              name: safeTitle(page.pane.name),
              icon: collectionIcon(page.pane.icon),
            })
          return {
            url: url.href,
            title: safeTitle(page.title) || displayURL(url.href),
            ...(pane && { pane }),
          }
        })
        const { weights, focused } = item
        const sizes =
          pages.length > 1 &&
          Array.isArray(weights) &&
          weights.length === pages.length &&
          weights.every((n: unknown) => typeof n === 'number' && n >= 0 && n <= 1)
            ? normalise(weights)
            : undefined
        return {
          type: 'tab',
          pages,
          icon,
          vertical: item.vertical === true,
          name: name || undefined,
          weights: sizes,
          focused:
            Number.isInteger(focused) && focused >= 0 && focused < pages.length ? focused : undefined,
        }
      })
    }
    const items = read(data.items, 0)
    const pinnedCount =
      data.kind === 'Space' &&
      Number.isInteger(data.pinnedCount) &&
      data.pinnedCount >= 0 &&
      data.pinnedCount <= items.length
        ? data.pinnedCount
        : undefined
    return {
      kind: data.kind,
      name: safeTitle(data.name) || data.kind,
      items,
      pinnedCount,
      ...(data.kind === 'Space' && {
        theme: readLocalTheme(data.theme),
        icon: collectionIcon(data.icon),
      }),
    }
  } catch {
    return
  }
}

const escapeHTML = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function collectionHTML(collection: Collection) {
  const title = escapeHTML(collection.name)
  const groups = (items: ImportItem[]): string =>
    items
      .map((item) => {
        if (item.type === 'group')
          return '<section><h2>' + escapeHTML(item.name) + '</h2>' + groups(item.children) + '</section>'
        return (
          '<div>' +
          item.pages
            .filter((p) => webURL(p.url))
            .map(
              (p) =>
                '<a rel="noreferrer noopener" href="' +
                escapeHTML(p.url) +
                '"><b>' +
                escapeHTML(item.name || p.title) +
                '</b><small>' +
                escapeHTML(displayURL(p.url)) +
                '</small></a>',
            )
            .join('') +
          '</div>'
        )
      })
      .join('')
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';base-uri \'none\';form-action \'none\'"><title>' +
    title +
    '</title><style>body{background:linear-gradient(140deg,#eaedff,#fff7f2);color:#202334;font:16px/1.4 system-ui,sans-serif;max-width:680px;min-height:100vh;margin:auto;padding:9vh 5vw;box-sizing:border-box;overflow-wrap:anywhere}h1{font-size:clamp(32px,7vw,58px);letter-spacing:-.05em;margin:.15em 0 .7em}section{margin:20px 0 28px}section section{border-left:2px solid #38324e24;padding-left:1em}h2{font-size:18px}div{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}a{display:grid;color:inherit;text-decoration:none;padding:15px 20px;background:#ffffffba;border:1px solid #fff;box-shadow:0 3px 6px #3414680b;border-radius:16px;flex:1 1 190px;gap:2px}a:hover{background:white}small{opacity:.64}</style><body><main><small>Shared from Arc Rebuilt</small><h1>' +
    title +
    '</h1>' +
    groups(collection.items) +
    '</main></body></html>'
  )
}
