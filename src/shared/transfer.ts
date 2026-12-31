import { arcCollection, splitPages } from './arcCollection'
import { collectionLink } from './sharing'
import { importOpeners } from './importOpeners'
import { regularItems, sectionIDs, sectionOwner, sidebarRecords, windowSidebar } from './arcContainers'
import {
  dict,
  iconFor,
  list,
  string,
  unwrap,
  pairs,
  splitLayout,
  type TabIconReader,
  savedTab,
  sidebarDetail,
  sidebarItemId,
  readArcTheme,
  readLocalTheme,
  windowContext,
  type Dict,
} from './arcFormat'
import { macSymbolName } from './symbols'
import { groupColor } from './groupColors'
import { savedDirectory, savedOwner } from './arcProfile'
import { originalSpace, readArcRoutes, type RoutePlan } from './arcRoutes'
import { Parser } from 'htmlparser2'
import type {
  Bookmark,
  ID,
  PaneLabel,
  Position,
  Profile,
  Workspace,
  Zone,
  Theme,
  TodayGroup,
} from './types'
import { addressDocumentURL, displayURL, webURL } from './urls'
import { themeList, emptyTheme } from './themes'
import {
  addTab,
  bookmark,
  makeFolder,
  MAX_FAVORITES,
  MAX_PANES,
  newProfile,
  newSpace,
  numberUnnamedSpaces,
  pageFor,
  paneLabel,
  restorePaneLabel,
  profileFor,
  tabById,
  uid,
} from './workspace'

import type { ArcDocumentLink, GitHubFilters } from './types'
import {
  switchLocalPage,
  switchDocument,
  switchPageName,
  switchWelcomePage,
  type ExtensionPageTarget,
} from './arcLocalPage'
import {
  bookmarkLimit,
  bookmarkKey,
  bookmarkPNG,
  bookmarkIconBudget,
  bookmarkTitle,
  type BookmarkDates,
  type BookmarkRoot,
  type BookmarkNode,
} from './bookmarks'
import { arcLivePull, githubSource } from './arcLivePull'
import { arcPullFilters, parsePull, repositoryNames } from './pulls'

type ImportedBookmark = BookmarkDates & {
  root?: BookmarkRoot
  title?: string
  icon?: string
  sourceFolder?: string
}

export type ImportItem =
  | {
      type: 'group'
      bookmark?: ImportedBookmark
      name: string
      children: ImportItem[]
      icon?: string
      sourceId?: string
      live?: true
      filters?: GitHubFilters
      hiddenRepositories?: string[]
      hiddenPulls?: string[]
    }
  | {
      type: 'tab'
      bookmark?: ImportedBookmark
      todayGroup?: TodayGroup
      sourceIds?: string[]
      liveItemId?: string
      livePull?: string
      referrer?: string
      unread?: boolean
      pages: (Bookmark & {
        muted?: boolean
        document?: ArcDocumentLink
        extensionPage?: ExtensionPageTarget
        pane?: PaneLabel
        referrer?: string
      })[]
      name?: string
      icon?: string
      vertical?: boolean
      weights?: number[]
      focused?: number
    }

export interface ImportSpace {
  arcSpaceId?: string
  automaticName?: boolean
  name: string
  icon: string
  profile: string
  theme?: Theme
  favorites: ImportItem[]
  pinned: ImportItem[]
  today: ImportItem[]
}

export interface Plan {
  spaces: ImportSpace[]
  source: 'Arc sidebar' | 'Markdown' | 'Bookmarks'
  skipped: number
  unmatchedProfiles?: number
  recoverable?: { space: ImportSpace; before: number }[]
  recoveryLimited?: true
  conflictingLocations?: true
  expandedShares?: number
}

export const locationWarning =
  'Some sidebar items listed conflicting locations. Only links with a clear location can be restored.'

const MAX_LINKS = 30_000
const MAX_DEPTH = 64
const values = (value: unknown) => (Array.isArray(value) ? value : Object.values(dict(value)))
const title = (value: unknown) =>
  string(value)
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 512)
const blank = (name: string, profile = ''): ImportSpace => ({
  name,
  profile,
  icon: '',
  favorites: [],
  pinned: [],
  today: [],
})

// Read only bookmark-shaped fields into a fresh, inert tree. No imported
// scripts, saved permissions or extension paths survive. An Arc Space
// UUID can suggest a destination during a separate route review.
class Reader {
  plan: Plan
  private count = 0
  constructor(source: Plan['source']) {
    this.plan = { source, spaces: [], skipped: 0 }
  }
  link(raw: unknown, label: unknown, switchDetails = false): ImportItem | undefined {
    const value = string(raw).trim()
    const local = switchDetails && switchLocalPage(value, 'stage')
    if (local) {
      this.reserveDocument()
      return { type: 'tab', pages: [local] }
    }
    const url =
      value.length <= 32_768 &&
      (this.plan.source === 'Arc sidebar' ? addressDocumentURL(value) : webURL(value))
    if (!url) {
      this.plan.skipped++
      return
    }
    const limit = this.plan.source === 'Bookmarks' ? bookmarkLimit : MAX_LINKS
    if (++this.count > limit)
      throw Error(
        'This file contains more than ' +
          limit.toLocaleString('en-US') +
          ' links. Import a smaller selection.',
      )
    return { type: 'tab', pages: [{ url: url.href, title: title(label) || displayURL(url.href) }] }
  }
  get sidebarFull() {
    return this.count >= MAX_LINKS
  }
  reserveDocument() {
    if (++this.count > MAX_LINKS) throw Error('This sidebar has too many items.')
  }
  space(label: string, profile = '') {
    if (this.plan.spaces.length >= 500) throw Error('This file contains more than 500 Spaces.')
    const space = blank(title(label) || 'Space ' + (this.plan.spaces.length + 1), profile)
    this.plan.spaces.push(space)
    return space
  }
  finish() {
    if (this.plan.source === 'Bookmarks') {
      const size = bookmarkItemCount(this.plan.spaces[0].pinned)
      if (size > bookmarkLimit)
        throw Error('There are too many bookmark folders and links in this file.')
      if (size) return this.plan
    }
    if (!this.count && !(this.plan.source === 'Arc sidebar' && this.plan.spaces.length))
      throw Error('No web links were found. Choose an Arc export, an Arc sidebar, or browser bookmarks.')
    return this.plan
  }
}

function readMarkdown(body: string) {
  const reader = new Reader('Markdown')
  let space: ImportSpace | undefined
  let zone: Zone = 'pinned'
  const parents: { level: number; children: ImportItem[] }[] = []
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    const heading = line.match(/^(#{1,64})\s+(.+)$/)
    if (heading) {
      const level = heading[1].length
      const name = title(heading[2])
      if (level === 1) {
        space = reader.space(name)
        zone = 'pinned'
        parents.length = 0
        continue
      }
      space ??= reader.space('Imported')
      while (parents.length && parents.at(-1)!.level >= level) parents.pop()
      if (
        level === 2 &&
        /^(favorites?|favourites?|pinned(?: tabs?)?|today(?: tabs?)?|unpinned(?: tabs?)?)$/i.test(name)
      ) {
        zone = /^fav/i.test(name) ? 'favorites' : /^(today|unpinned)/i.test(name) ? 'today' : 'pinned'
        continue
      }
      zone = 'pinned'
      const children: ImportItem[] = []
      const root = parents.at(-1)?.children ?? space.pinned
      root.push({ type: 'group', name, children })
      parents.push({ level, children })
      continue
    }
    const bullet = line.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    // A delimited destination may itself contain ]( in its query.
    // Use the outer delimiter before considering a plain Markdown URL.
    const marked = bullet.match(/^\[(.*)\]\((<[^<>]+>)\)$/) ?? bullet.match(/^\[(.*)\]\((.+)\)$/)
    if (!marked && !/^<?[\w-]+:/.test(bullet)) continue
    const label = marked?.[1]?.replace(/\\([\\[\]])/g, '$1')
    const href = (marked?.[2] ?? bullet).trim().replace(/^<|>$/g, '')
    const link = reader.link(href, label)
    if (link) {
      space ??= reader.space('Imported')
      const target = parents.at(-1)?.children ?? space[zone]
      target.push(link)
    }
  }
  return reader.finish()
}

// Keep ordinary sidebar import items compact. A bookmark can have a
// longer (or intentionally empty) title than its sidebar representation.
function withBookmark(item: ImportItem, details: ImportedBookmark) {
  const shown = item.type === 'tab' ? item.pages[0].title : item.name
  if (details.title === shown) delete details.title
  const fields = Object.entries(details).filter(([, v]) => v !== undefined)
  if (fields.length) item.bookmark = Object.fromEntries(fields)
  return item
}

// Switch counts every user-created folder, even when it contains no links.
// Chromium's permanent roots already exist in every destination Profile.
export function bookmarkItemCount(items: ImportItem[]) {
  let total = 0
  function visit(item: ImportItem, level: number) {
    const root = item.type === 'group' && level === 1 && item.bookmark?.root
    if (level > MAX_DEPTH) throw Error('This bookmarks file is nested too deeply.')
    if (!root) total++
    if (item.type === 'group') for (const child of item.children) visit(child, root ? 1 : level + 1)
  }
  for (const item of items) visit(item, 1)
  return total
}

function readHtml(body: string) {
  const reader = new Reader('Bookmarks')
  const root = reader.space('Bookmarks').pinned
  let folders = 0
  let imageBudget = bookmarkIconBudget
  const stack: ImportItem[][] = [root]
  let next: ImportItem[] | undefined
  let attributes: Record<string, string> = {}
  function stamp(value: string) {
    return /^[1-9]\d{0,11}$/.test(value) ? Number(value) * 1000 : undefined
  }
  let capturing = '',
    label = '',
    url = ''
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === 'dl') {
          if (stack.length > MAX_DEPTH + 2) throw Error('This bookmarks file is nested too deeply.')
          stack.push(next ?? stack.at(-1)!)
          next = undefined
        }
        if (name === 'a' || name === 'h3') {
          label = ''
          capturing = name
          url = attrs.href
          attributes = attrs
        }
      },
      ontext(text) {
        if (capturing && label.length < 4096) label += text
      },
      onclosetag(name) {
        if (name === 'dl' && stack.length > 1) stack.pop()
        if (name !== capturing) return
        capturing = ''
        const bookmark: ImportedBookmark = {
          title: bookmarkTitle(label),
          dateAdded: stamp(attributes.add_date),
        }
        if (name === 'h3') {
          if (++folders > bookmarkLimit + 3)
            throw Error('There are too many bookmark folders in this file.')
          next = []
          bookmark.dateGroupModified = stamp(attributes.last_modified)
          if (stack.at(-1) === root) {
            const hint = attributes['data-bookmarks-root']
            if (attributes.personal_toolbar_folder?.toLowerCase() === 'true')
              bookmark.root = 'bookmarks-bar'
            else if (hint === 'other' || hint === 'mobile') bookmark.root = hint
          }
          stack
            .at(-1)!
            .push(
              withBookmark(
                { type: 'group', name: title(label) || 'Untitled', children: next },
                bookmark,
              ),
            )
        } else if (name === 'a') {
          const link = reader.link(url, label)
          if (link) {
            const image = attributes.icon
            if (image && image.length <= imageBudget && bookmarkPNG(image)) {
              bookmark.icon = image
              imageBudget -= image.length
            }
            stack.at(-1)!.push(withBookmark(link, bookmark))
          }
        }
      },
    },
    { decodeEntities: true },
  )
  parser.end(body)
  return reader.finish()
}

// Chrome serializes microseconds since 1601 as decimal strings. Truncate
// before conversion to avoid rounding a date across a millisecond boundary.
function bookmarkDate(raw: unknown) {
  if (typeof raw !== 'string' || !/^[0-9]{16,19}$/.test(raw)) return
  const n = Number(raw.slice(0, -3)) - 11_644_473_600_000
  return n > 0 && n <= 8_640_000_000_000_000 ? n : undefined
}

function readBookmarkJson(data: Dict) {
  const reader = new Reader('Bookmarks')
  const space = reader.space('Bookmarks')
  // Only a unique source ID may identify a folder. A duplicate on a URL,
  // even a skipped one, makes that reference ambiguous too.
  const sourceIds = new Map<string, ImportItem | null | undefined>()
  let size = 0
  function visit(value: unknown, into: ImportItem[], level: number, root?: BookmarkRoot) {
    if (++size > bookmarkLimit + 3)
      throw Error('There are too many bookmark folders and links in this file.')
    if (level > MAX_DEPTH) throw Error('This bookmarks file is nested too deeply.')
    const item = dict(value)
    const raw = item.name ?? item.title
    const name = title(item.name) || title(item.title)
    const bookmark: ImportedBookmark = {
      title: typeof raw === 'string' ? bookmarkTitle(raw) : undefined,
      dateAdded: bookmarkDate(item.date_added),
    }
    const source = bookmarkKey(item.id) && item.id !== '0' ? item.id : undefined
    if (source) sourceIds.set(source, sourceIds.has(source) ? null : undefined)
    if (Array.isArray(item.children)) {
      bookmark.root = root
      bookmark.dateGroupModified = bookmarkDate(item.date_modified)
      const children: ImportItem[] = []
      for (const child of item.children) visit(child, children, level + 1)
      // Empty custom folders are meaningful. Do not copy empty permanent
      // roots into the sidebar just because Chrome always writes them.
      if (children.length || !root) {
        const folder = withBookmark({ type: 'group', name: name || 'Untitled', children }, bookmark)
        into.push(folder)
        if (source && sourceIds.get(source) !== null) sourceIds.set(source, folder)
      }
    } else if (item.url || item.uri) {
      const link = reader.link(item.url ?? item.uri, raw)
      if (link) {
        bookmark.dateLastUsed = bookmarkDate(item.date_last_used)
        into.push(withBookmark(link, bookmark))
      }
    }
  }
  for (const [key, root] of Object.entries(
    data.roots && !Array.isArray(data.roots) ? dict(data.roots) : values(data.roots ?? data.children),
  )) {
    const kind =
      key === 'bookmark_bar'
        ? 'bookmarks-bar'
        : key === 'other'
          ? 'other'
          : key === 'synced'
            ? 'mobile'
            : undefined
    visit(root, space.pinned, 0, kind)
  }
  for (const [id, folder] of sourceIds) if (folder) (folder.bookmark ??= {}).sourceFolder = id
  return reader.finish()
}

// Swift encodes non-string dictionary keys as alternating keys and values.
// Only a paired global key can take precedence over a larger collection.
// Older exports also contain unpaired records, so keep a readable fallback.
export function fullSidebar(sidebar: Dict): Dict {
  if (windowSidebar(sidebar)) return {}
  const { containers } = sidebar
  if (!containers || typeof containers !== 'object') return sidebar
  let best = sidebar,
    weight = -1
  for (const [index, raw] of Object.entries(containers)) {
    const candidate = dict(raw)
    const key = Array.isArray(containers) ? containers[Number(index) - 1] : index
    // Do this before ranking legacy/unpaired rows. A damaged or missing
    // global record must never turn a private window into regular Spaces.
    if (windowContext(key) || windowSidebar(candidate)) continue
    const { items, spaces } = candidate
    if (!items || typeof items !== 'object' || !spaces) continue
    const count = sidebarRecords(spaces).length
    if (!count) continue
    const paired = !Array.isArray(containers) || Number(index) % 2 === 1
    if (paired && (key === 'global' || Object.hasOwn(dict(key), 'global'))) return candidate
    const size = count + (Array.isArray(items) ? items.length : Object.keys(items).length)
    if (size > weight) {
      best = candidate
      weight = size
    }
  }
  return best
}

function liveFolderData(entry: Dict) {
  const list = dict(unwrap(dict(entry.data).list))
  return (
    list.automaticLiveFolderData ||
    dict(entry.customInfo).automaticLiveFolderData ||
    entry.automaticLiveFolderData
  )
}
export function isLiveFolder(entry: Dict) {
  return !!liveFolderData(entry)
}

// AutomaticLiveFolderData uses an enum-wrapped filter and a set of
// LiveItem.IDs. Retain the filters and validated local exclusions. Leave the account,
// refresh status and any provider-specific data in the source.
function liveDetails(entry: Dict) {
  const raw = liveFolderData(entry)
  if (!raw) return {}
  const source = dict(unwrap(raw))
  const github = dict(unwrap(source.github ?? source.gitHub))
  const filter = dict(unwrap(source.filter))
  const options = [
    source,
    github,
    dict(unwrap(filter.github ?? filter.gitHub)),
    dict(unwrap(source.pullRequestFilter)),
    dict(unwrap(github.pullRequestFilter)),
  ]
  const attributes = options.map((o) => unwrap(o.attributes)).filter((v) => v !== undefined)
  const [mask] = attributes
  const filters = attributes.length === 1 ? arcPullFilters(dict(mask).rawValue ?? mask) : undefined
  const names: string[] = []
  for (const option of options) {
    for (const rawName of list(option.hiddenRepositories).slice(0, 256)) {
      const field = unwrap(rawName)
      const row = dict(field)
      const provider = unwrap(row.provider)
      if (provider != null && provider !== 'github' && !Object.hasOwn(dict(provider), 'github')) continue
      const owner = string(row.owner) || string(dict(row.owner).login)
      names.push(
        string(field) ||
          string(row.nameWithOwner) ||
          string(row.fullName) ||
          (owner && string(row.name) ? owner + '/' + string(row.name) : ''),
      )
    }
  }
  const hidden = repositoryNames(names).slice(0, 256)
  const excluded = new Set<string>()
  for (const raw of list(source.hiddenItems).slice(0, 1024)) {
    const id = unwrap(raw)
    const address = string(id) || string(unwrap(dict(id).url))
    if (!address || address.length > 2048) continue
    const pull = parsePull(address)
    if (pull) excluded.add(pull.url.toLowerCase())
  }
  return {
    live: true as const,
    ...(filters && { filters }),
    ...(hidden.length ? { hiddenRepositories: hidden } : {}),
    ...(excluded.size ? { hiddenPulls: [...excluded] } : {}),
  }
}
export function readSidebar(
  data: Dict,
  options?: {
    spaceForFavorites: (directory: string) => string | undefined
    readIcon: TabIconReader
    excludeWindow: (id: string) => boolean
  },
) {
  const { spaceForFavorites, readIcon, excludeWindow } = options ?? {}
  const switchDetails = !!options
  const reader = new Reader('Arc sidebar')
  const sidebar = dict(data.sidebar ?? data)
  const container = windowSidebar(data) ? {} : fullSidebar(sidebar)
  const { items, childOf, root } = regularItems(container.items)
  const favorites = new Map<string, string>()
  const claimed = new Map<string, string | null>()
  let unmatched = 0
  function addFavorites(key: unknown, id: string) {
    const row = root(id)
    const type = row && sectionOwner(row)
    if (!type || Object.hasOwn(type, 'spaceItems')) return
    const directory = savedDirectory(key)
    if (!directory) {
      if (Object.hasOwn(type, 'topApps')) claimed.set(id, null)
      unmatched++
      return
    }
    if (claimed.has(id) && claimed.get(id) !== directory) {
      // The item and its index must not name two different owners.
      claimed.set(id, null)
      unmatched++
      return
    }
    claimed.set(id, directory)
    favorites.set(directory === 'Default' ? '' : directory, id)
  }
  for (const [id, item] of items) {
    if (!dict(item.data).itemContainer) continue
    const type = sectionOwner(item)
    if (type && Object.hasOwn(type, 'topApps')) addFavorites(type.topApps, id)
  }
  for (const [profile, raw] of pairs(container.topAppsContainerIDs)) {
    const id = sidebarItemId(raw)
    if (id) addFavorites(profile, id)
  }
  for (const [key, id] of favorites) if (claimed.get(id) === null) favorites.delete(key)
  const visited = new Set<string>()
  function children(id: string, depth = 0, paneIDs?: string[], details = switchDetails): ImportItem[] {
    const item = items.get(id)
    if (!item || depth > MAX_DEPTH) return []
    const output: ImportItem[] = []
    for (const child of list(item.childrenIds ?? item.childrenIDs)) {
      const key = sidebarItemId(child)
      const entry = childOf(key, id)
      if (!entry && items.has(key) && key !== id) reader.plan.conflictingLocations = true
      if (!entry || visited.has(key) || depth === MAX_DEPTH) {
        reader.plan.skipped++
        continue
      }
      visited.add(key)
      const payload = dict(entry.data)
      if (
        (Object.hasOwn(payload, 'sharedObject') || Object.hasOwn(payload, 'welcomeToArc')) &&
        Object.keys(payload).length !== 1
      ) {
        reader.plan.skipped++
        continue
      }
      const icon = iconFor(entry) || iconFor(sidebarDetail(payload))
      const name = title(entry.title)
      if (payload.tab) {
        // Recovery is optional. Running out of room for it must not make
        // a previously readable sidebar fall back to an older snapshot.
        if (switchDetails && !details && reader.sidebarFull) {
          reader.plan.recoveryLimited = true
          reader.plan.skipped++
          continue
        }
        const source = dict(unwrap(payload.tab))
        const saved = savedTab(source)
        const pull = details && source.liveItemID != null ? arcLivePull(source.liveItemID) : undefined
        // Arc can save a live tab before the first navigation sets savedURL.
        // Recover it from this sidebar row only, never from the optional cache.
        const address = saved.url ?? (pull && githubSource(liveFolderData(item)) ? pull : undefined)
        const link = reader.link(address, saved.title ?? entry.title, details)
        if (link?.type === 'tab') {
          paneIDs?.push(key)
          if (details && source.liveItemID) {
            const raw = unwrap(source.liveItemID)
            if (pull && pull.toLowerCase() === parsePull(link.pages[0].url)?.url.toLowerCase())
              link.livePull = pull.toLowerCase()
            const live = string(raw) || string(unwrap(dict(raw).rawValue ?? dict(raw).id))
            if (/^[A-Za-z0-9_-]{1,128}$/.test(live)) link.liveItemId = live
          }
          const page = link.pages[0]
          if (saved.muted) page.muted = true
          if (details && readIcon && !page.document && webURL(page.url)) {
            const icon = readIcon(source, key)
            if (icon) page.favicon = icon
          }
          output.push({
            ...link,
            name: switchPageName(link.pages[0], name, address),
            icon: icon || undefined,
            sourceIds: [key],
            referrer: sidebarItemId(source.referrerID ?? entry.referrerID) || undefined,
            unread: (entry.isUnread ?? source.isUnread) === true || undefined,
          })
        }
      } else if (details && payload.welcomeToArc) {
        const page = switchWelcomePage(payload.welcomeToArc)
        if (!page) {
          reader.plan.skipped++
          continue
        }
        reader.reserveDocument()
        paneIDs?.push(key)
        output.push({
          type: 'tab',
          name: switchPageName(page, name),
          icon: icon || undefined,
          sourceIds: [key],
          unread: entry.isUnread === true || undefined,
          pages: [page],
        })
      } else if (details && payload.sharedObject) {
        const collection = arcCollection(
          payload.sharedObject,
          name,
          () => reader.plan.skipped++,
          () => reader.reserveDocument(),
        )
        if (!collection) {
          reader.plan.skipped++
          continue
        }
        const url = collectionLink(collection)
        if (!url) {
          // A share URL is intentionally bounded. Preserve the links
          // as an ordinary local folder if the snapshot exceeds it.
          reader.plan.expandedShares = (reader.plan.expandedShares ?? 0) + 1
          const [first] = collection.items
          const folder =
            collection.kind === 'Folder' && collection.items.length === 1 && first.type === 'group'
              ? first
              : undefined
          output.push({
            type: 'group',
            name: name || collection.name,
            icon: icon || collection.icon || folder?.icon,
            sourceId: key,
            children: folder?.children ?? collection.items,
          })
          continue
        }
        paneIDs?.push(key)
        output.push({
          type: 'tab',
          name: name || undefined,
          icon: icon || undefined,
          sourceIds: [key],
          unread: entry.isUnread === true || undefined,
          pages: [{ url, title: collection.name }],
        })
      } else if (details && (payload.easel || payload.arcDocument)) {
        reader.reserveDocument()
        paneIDs?.push(key)
        output.push({
          type: 'tab',
          name: name || undefined,
          icon: icon || undefined,
          sourceIds: [key],
          unread: entry.isUnread === true || undefined,
          pages: [switchDocument(payload, name)],
        })
      } else if (payload.tabGroup) {
        // Import the children even if the original group title is missing.
        const group = title(dict(unwrap(payload.tabGroup)).title).slice(0, 160)
        for (const child of children(key, depth + 1, undefined, details)) {
          if (group && child.type === 'tab') child.todayGroup = { id: key, title: group }
          output.push(child)
        }
      } else if (payload.list) {
        output.push({
          type: 'group',
          ...(details
            ? {
                sourceId: key,
                ...liveDetails(entry),
              }
            : {}),
          name: name || 'Untitled',
          icon: icon || undefined,
          children: children(key, depth + 1, undefined, details),
        })
      } else if (payload.splitView) {
        const ids: string[] = []
        const tabs = children(key, depth + 1, ids, details)
        const pages = splitPages(tabs)
        if (
          pages.length > MAX_PANES ||
          ids.length !== pages.length ||
          tabs.some((t) => t.type === 'group')
        )
          output.push(...tabs)
        else if (pages.length)
          output.push({
            type: 'tab',
            pages,
            name: name || undefined,
            icon: icon || undefined,
            sourceIds: [key, ...ids],
            unread: entry.isUnread === true || undefined,
            ...splitLayout(dict(payload.splitView), ids),
          })
        else reader.plan.skipped++
      } else if (payload.itemContainer) output.push(...children(key, depth + 1, undefined, details))
      else reader.plan.skipped++
    }
    return output
  }
  const spaces = sidebarRecords(container.spaces)
  const order = list(container.spaceIDs ?? container.spaceIds).map(sidebarItemId)
  if (order.length) {
    const index = new Map(order.map((id, i) => [id, i]))
    spaces.sort((a, b) => (index.get(string(a.id)) ?? Infinity) - (index.get(string(b.id)) ?? Infinity))
  }
  // Determine every root before visiting any tabs. Otherwise Space
  // order would choose which Profile receives a conflicting collection.
  const sections = new Set<string>()
  const repeated = new Set<string>()
  const sourceIds = new Set<string>()
  const repeatedSpaces = new Set<string>()
  const roots = spaces.map((s) => {
    // Links from the Archive, windows and Air Traffic Control use a
    // case-insensitive UUID. Selection must never resolve a collision.
    const source = originalSpace(s.id)
    if (source) {
      if (sourceIds.has(source)) repeatedSpaces.add(source)
      sourceIds.add(source)
    }
    const pinned = sectionIDs(s, 'pinned', items, excludeWindow)
    const today = sectionIDs(s, 'unpinned', items, excludeWindow)
    for (const id of [...pinned, ...today]) {
      if (claimed.has(id) || sections.has(id) || !root(id)) repeated.add(id)
      sections.add(id)
    }
    return { pinned, today }
  })
  if (repeated.size || repeatedSpaces.size) reader.plan.conflictingLocations = true
  reader.plan.skipped += repeated.size
  for (const [profile, id] of favorites) if (repeated.has(id)) favorites.delete(profile)
  const section = (id: string) => (repeated.has(id) ? [] : children(id))
  const sharedFavorites = new Map<string, ImportItem[]>()
  const owners = spaces.map((value) => savedOwner(value))
  const reserved = new Set(owners)
  const unassigned: { index: number; before: number }[] = []
  let recovered = 0
  for (const [i, value] of spaces.entries()) {
    if (windowSidebar(value)) continue
    let owner = owners[i]
    if (owner === null) {
      unmatched++
      if (switchDetails) {
        unassigned.push({ index: i, before: reader.plan.spaces.length })
        continue
      }
      // The standalone importer can still recover links in a fresh Profile.
      // Keep damaged Spaces separate from each other and all known Profiles.
      do owner = 'Recovered Profile ' + ++recovered
      while (reserved.has(owner) || favorites.has(owner))
    }
    const profile = owner && owner !== 'Default' ? owner : ''
    const label = string(value.title ?? value.name)
    const space = reader.space(label, profile)
    if (!title(label)) space.automaticName = true
    space.icon = iconFor(value)
    const source = originalSpace(value.id)
    if (source && !repeatedSpaces.has(source)) space.arcSpaceId = source
    space.theme = readArcTheme(dict(unwrap(value.customInfo)).windowTheme) ?? emptyTheme
    if (!sharedFavorites.has(profile))
      sharedFavorites.set(profile, children(favorites.get(profile) ?? ''))
    space.favorites = sharedFavorites.get(profile)!
    space.pinned = roots[i].pinned.flatMap(section)
    space.today = roots[i].today.flatMap(section)
  }
  // Arc keeps Favorites at Profile level. A local Profile may have lost
  // its last Space. Only the folder switch knows which Profiles still
  // exist, and can associate their Favorites without exposing them elsewhere.
  if (switchDetails && spaceForFavorites)
    for (const [profile, id] of favorites) {
      if (sharedFavorites.has(profile)) continue
      const name = spaceForFavorites(profile || 'Default')
      if (!name) continue
      const links = children(id)
      if (!links.length) continue
      const space = reader.space(name, profile)
      space.theme = emptyTheme
      space.favorites = links
    }
  // Parse known owners first. A damaged Space can recover its own visible
  // links and artwork, never another Profile's Favorites, icon cache, file
  // references, live integrations or records joined by an Arc identifier.
  for (const { index, before } of unassigned) {
    if (reader.plan.spaces.length + (reader.plan.recoverable?.length ?? 0) >= 500) {
      reader.plan.recoveryLimited = true
      reader.plan.skipped++
      continue
    }
    const value = spaces[index]
    const space = blank(title(value.title ?? value.name) || 'Space ' + (index + 1))
    space.icon = iconFor(value)
    space.theme = readArcTheme(dict(unwrap(value.customInfo)).windowTheme) ?? emptyTheme
    const links = (id: string) => (repeated.has(id) ? [] : children(id, 0, undefined, false))
    space.pinned = roots[index].pinned.flatMap(links)
    space.today = roots[index].today.flatMap(links)
    ;(reader.plan.recoverable ??= []).push({ space, before })
  }
  if (unmatched) {
    reader.plan.unmatchedProfiles = unmatched
    // Do not replace the chosen sidebar with a stale snapshot just because
    // its Spaces have no safe destination.
    if (switchDetails && !reader.plan.spaces.length) return reader.plan
  }
  return reader.finish()
}

// A sidebar file chosen by the user is untrusted, including a copy of
// our own workspace. Rebuild inert links using the same bounds as other
// import formats. Never import scripts, media paths, or permission grants.
function readLocalSidebar(data: Dict) {
  const reader = new Reader('Arc sidebar')
  const items = dict(data.items)
  const seen = new Set<string>()
  const usedNames = new Set<string>()
  const profiles = new Map<string, { name: string; favorites: ImportItem[] }>()
  const icon = (value: unknown) => {
    const key = string(value).trim()
    return macSymbolName(key) ? key : key.slice(0, 32) || undefined
  }
  function children(raw: unknown, depth = 0): ImportItem[] {
    if (depth > MAX_DEPTH) throw Error('This sidebar contains too many nested folders.')
    const output: ImportItem[] = []
    for (const key of list(raw)) {
      const id = string(key)
      if (!id || seen.has(id) || !Object.hasOwn(items, id)) {
        reader.plan.skipped++
        continue
      }
      seen.add(id)
      if (seen.size > MAX_LINKS * 2) throw Error('This sidebar contains too many items.')
      const item = dict(items[id])
      if (item.kind === 'folder') {
        output.push({
          type: 'group',
          name: title(item.name) || 'Untitled',
          icon: icon(item.icon),
          children: children(item.children, depth + 1),
        })
        continue
      }
      if (item.kind !== 'tab') {
        reader.plan.skipped++
        continue
      }
      const pages: Extract<ImportItem, { type: 'tab' }>['pages'] = []
      const ids: string[] = []
      const factors: [string, unknown][] = []
      const weights = list(item.weights)
      const sources = list(item.pages)
      for (const [index, page] of sources.slice(0, MAX_PANES).map(dict).entries()) {
        const link = dict(page.home).url ? dict(page.home) : page
        const safe = reader.link(link.url, link.title)
        if (safe?.type !== 'tab') continue
        const key = string(page.id) || String(index)
        const child = dict(page.pane)
        const pane = paneLabel({ name: title(child.name), icon: icon(child.icon) })
        const referrer = string(page.referrerPageId)
        pages.push({
          ...safe.pages[0],
          muted: page.muted === true,
          ...(pane && { pane }),
          ...(referrer && { referrer }),
        })
        factors.push([key, weights[index]])
        ids.push(key)
      }
      const group = dict(item.todayGroup)
      const groupName = title(group.title).slice(0, 160)
      const groupId = string(group.id).slice(0, 128)
      if (sources.length > MAX_PANES) reader.plan.skipped += sources.length - MAX_PANES
      if (pages.length)
        output.push({
          type: 'tab',
          pages,
          name: title(item.name) || undefined,
          icon: icon(item.icon),
          sourceIds: [id, ...ids],
          ...(groupName && groupId
            ? {
                todayGroup: {
                  title: groupName,
                  id: groupId,
                  ...(groupColor(group.color) ? { color: group.color } : {}),
                  ...(group.unnamed === true ? { unnamed: true as const } : {}),
                },
              }
            : {}),
          referrer: string(item.referrerId) || undefined,
          unread: item.unread === true || undefined,
          ...splitLayout(
            { itemWidthFactors: factors.flat(), axis: item.axis, focusItemID: item.activePage },
            ids,
          ),
        })
    }
    return output
  }
  if (list(data.profiles).length > 500) throw Error('This file contains more than 500 Profiles.')
  for (const profile of list(data.profiles).map(dict)) {
    const id = string(profile.id)
    if (!id || profiles.has(id)) continue
    const fallback = 'Profile ' + (profiles.size + 1)
    const label = title(profile.name) || fallback
    let name = profiles.size ? label : ''
    for (let i = 2; usedNames.has(name); i++) name = label + ' ' + i
    usedNames.add(name)
    profiles.set(id, { name, favorites: children(profile.favorites) })
  }
  for (const raw of list(data.spaces).map(dict)) {
    const profile = profiles.get(string(raw.profileId))
    if (!profile) throw Error('A Space in this file is missing its Profile.')
    const space = reader.space(title(raw.name), profile.name)
    if (raw.automaticName === true) space.automaticName = true
    space.pinned = children(raw.pinned)
    space.today = children(raw.today)
    space.favorites = profile.favorites
    space.icon = icon(raw.icon) ?? ''
    space.theme = readLocalTheme(raw.theme)
  }
  return reader.finish()
}

export function parseImport(text: string): Plan
export function parseImport(text: string, includeRoutes: boolean): Plan | RoutePlan
export function parseImport(text: string, includeRoutes = false): Plan | RoutePlan {
  const body = text.trim()
  if (body.startsWith('{')) {
    let parsed: Dict
    try {
      parsed = dict(JSON.parse(body))
    } catch {
      throw Error('This JSON file is incomplete or damaged.')
    }
    if (
      parsed.format === 'arc-rebuilt-sidebar-v1' ||
      (parsed.schema === 1 && Array.isArray(parsed.profiles) && parsed.items && parsed.spaces)
    )
      return readLocalSidebar(parsed)
    if (parsed.sidebar || parsed.containers || (parsed.items && parsed.spaces))
      return readSidebar(parsed)
    if (includeRoutes && parsed.rules && Object.hasOwn(parsed, 'defaultDestination'))
      return readArcRoutes(parsed)
    return readBookmarkJson(parsed)
  }
  if (/<(?:!doctype\s+netscape|a\s+[^>]*href\s*=|dl[>\s])/i.test(body)) return readHtml(body)
  return readMarkdown(body)
}

export function counts(space: ImportSpace) {
  let links = 0,
    folders = 0,
    splits = 0
  function visit(item: ImportItem) {
    if (item.type === 'group') {
      folders++
      item.children.forEach(visit)
    } else {
      links += item.pages.length
      if (item.pages.length > 1) splits++
    }
  }
  for (const item of [...space.favorites, ...space.pinned, ...space.today]) visit(item)
  return { links, folders, splits }
}

export function importInto(
  data: Workspace,
  spaceId: ID,
  onTab?: (tab: Extract<ImportItem, { type: 'tab' }>, id: ID) => void,
  onGroup?: (group: Extract<ImportItem, { type: 'group' }>, id: ID) => void,
  keepRepeatedFavorites = false,
) {
  const space = data.spaces.find((s) => s.id === spaceId)
  if (!space) throw Error('This Space is no longer available.')
  const profile = profileFor(data, space)
  let imported = 0
  const groups = new Map<string, ID>()
  const add = (item: ImportItem, zone: Zone, folderId?: ID): ID | undefined => {
    if (item.type === 'group') {
      const id = makeFolder(data, { spaceId: space.id, zone: 'pinned', folderId }, item.name)
      const folder = id && data.items[id]
      if (id && folder && folder.kind === 'folder') {
        folder.icon = item.icon
        folder.open = false
        onGroup?.(item, id)
        for (const child of item.children) add(child, 'pinned', id)
      }
      return id || undefined
    }
    if (zone === 'favorites') {
      if (
        !keepRepeatedFavorites &&
        profile.favorites.some((id) => {
          const prior = tabById(data, id)
          return (
            prior &&
            prior.pages.length === item.pages.length &&
            prior.pages.every((page, i) => page.url === item.pages[i].url)
          )
        })
      )
        return
      if (profile!.favorites.length >= MAX_FAVORITES) zone = 'pinned'
    }
    const pos: Position = {
      spaceId: space.id,
      zone,
      folderId,
      index: zone === 'today' ? space.today.length : undefined,
    }
    const [first, ...rest] = item.pages.map((p) => {
      const page = pageFor(p.url, p.title)
      if (p.muted) page.muted = true
      if (p.pane) page.pane = { ...p.pane }
      return page
    })
    const tab = addTab(data, first, pos, false)
    if (item.unread === true) tab.unread = true
    if (zone === 'today' && item.todayGroup) {
      const { id } = item.todayGroup
      if (!groups.has(id)) groups.set(id, uid())
      tab.todayGroup = { ...item.todayGroup, id: groups.get(id)! }
    }
    for (const page of rest) {
      if (zone !== 'today') page.home = bookmark(page)
      tab.pages.push(page)
    }
    tab.weights = item.weights ? [...item.weights] : tab.pages.map(() => 1 / tab.pages.length)
    tab.activePage = tab.pages[item.focused ?? 0]?.id ?? first.id
    tab.axis = item.vertical ? 'vertical' : 'horizontal'
    tab.name = item.name
    tab.icon = item.icon
    restorePaneLabel(tab)
    // The import itself makes no requests to any of these sites.
    tab.sleeping = true
    onTab?.(item, tab.id)
    imported += tab.pages.length
    return tab.id
  }
  return { add, count: () => imported }
}

export function importPlan(
  data: Workspace,
  plan: Plan,
  profileId: ID,
  selected: number[],
  asFavorites = false,
) {
  const current = data.profiles.find((v) => v.id === profileId) ?? data.profiles[0]
  const profiles = new Map<string, Profile>([['', current]])
  const inserted: ID[] = []
  const shared = new Set<string>()
  const openers = importOpeners()
  let imported = 0
  for (const index of selected) {
    const source = plan.spaces[index]
    if (!source) continue
    let profile = profiles.get(source.profile)
    if (!profile) {
      profile = newProfile(source.profile)
      data.profiles.push(profile)
      profiles.set(source.profile, profile)
    }
    const space = newSpace(
      source.name,
      profile.id,
      source.theme ?? themeList[data.spaces.length % themeList.length],
      source.icon,
    )
    if (source.automaticName) space.automaticName = true
    if (plan.source === 'Arc sidebar' && source.arcSpaceId) space.arcSpaceId = source.arcSpaceId
    data.spaces.push(space)
    inserted.push(space.id)
    const { add, count } = importInto(data, space.id, (tab, id) => {
      openers.record(tab, tabById(data, id)!, space.profileId)
    })
    const markdown = plan.source === 'Markdown'
    if (plan.source !== 'Arc sidebar' || !shared.has(source.profile)) {
      for (const fav of source.favorites) add(fav, markdown && !asFavorites ? 'pinned' : 'favorites')
      shared.add(source.profile)
    }
    for (const item of source.pinned) add(item, 'pinned')
    for (const item of source.today) add(item, 'today')
    imported += count()
  }
  openers.resolve()
  numberUnnamedSpaces(data.spaces)
  return { inserted, imported }
}

// Match Arc's Export Data layout. Spaces are level-one headings, followed
// by a Favorites list and recursively nested folder headings with bare URLs.
export function exportMarkdown(data: Workspace) {
  const lines: string[] = []
  function heading(name: string, level: number) {
    if (lines.length) lines.push('')
    lines.push('#'.repeat(level) + ' ' + title(name))
  }
  function writeTabs(ids: ID[]) {
    for (const id of ids) {
      const tab = tabById(data, id)
      if (!tab) continue
      for (const page of tab.pages) {
        const url = page.home?.url ?? page.url
        if (webURL(url)) lines.push('- ' + url)
      }
    }
  }
  function folders(ids: ID[], level: number) {
    for (const id of ids) {
      const folder = data.items[id]
      if (folder.kind !== 'folder') continue
      heading(folder.name, level)
      writeTabs(folder.children)
      folders(folder.children, level + 1)
    }
  }
  for (const [i, space] of data.spaces.entries()) {
    heading(space.name || 'Space ' + (i + 1), 1)
    heading('Favorites', 2)
    writeTabs([...profileFor(data, space).favorites, ...space.pinned, ...space.today])
    folders(space.pinned, 2)
  }
  return lines.join('\n') + '\n'
}

function escapeHTML(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function bookmarkHeader() {
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ]
}

export function exportBookmarkTree(root: BookmarkNode, icons?: ReadonlyMap<string, string>) {
  const out = bookmarkHeader()
  let budget = bookmarkIconBudget
  const date = (key: string, ms?: number) => (ms ? ' ' + key + '="' + Math.floor(ms / 1000) + '"' : '')
  function write(item: BookmarkNode, level: number) {
    const pad = '    '.repeat(level)
    const title = escapeHTML(item.title)
    const added = date('ADD_DATE', item.dateAdded)
    if (item.url !== undefined) {
      const icon = icons?.get(item.url)
      const attribute = icon && icon.length <= budget && bookmarkPNG(icon) ? ' ICON="' + icon + '"' : ''
      if (attribute) budget -= icon!.length
      if (webURL(item.url))
        out.push(
          pad + '<DT><A HREF="' + escapeHTML(item.url) + '"' + added + attribute + '>' + title + '</A>',
        )
      return
    }
    const kind =
      item.folderType === 'bookmarks-bar'
        ? ' PERSONAL_TOOLBAR_FOLDER="true"'
        : item.folderType
          ? ' DATA-BOOKMARKS-ROOT="' + item.folderType + '"'
          : ''
    out.push(
      pad +
        '<DT><H3' +
        added +
        date('LAST_MODIFIED', item.dateGroupModified) +
        kind +
        '>' +
        title +
        '</H3>',
      pad + '<DL><p>',
    )
    for (const child of item.children ?? []) write(child, level + 1)
    out.push(pad + '</DL><p>')
  }
  for (const item of root.children ?? []) write(item, 1)
  return [...out, '</DL><p>', ''].join('\n')
}

export function exportBookmarks(data: Workspace) {
  const out = bookmarkHeader()
  function group(name: string, depth: number, contents: () => void) {
    const pad = '    '.repeat(depth)
    out.push(pad + '<DT><H3>' + escapeHTML(name) + '</H3>', pad + '<DL><p>')
    contents()
    out.push(pad + '</DL><p>')
  }
  function write(ids: ID[], depth: number) {
    for (const id of ids) {
      const item = data.items[id]
      if (item.kind === 'folder') group(item.name, depth, () => write(item.children, depth + 1))
      else
        for (const page of item.pages) {
          const link = page.home ?? page
          if (webURL(link.url))
            out.push(
              '    '.repeat(depth) +
                '<DT><A HREF="' +
                escapeHTML(link.url) +
                '">' +
                escapeHTML(item.name || link.title || link.url) +
                '</A>',
            )
        }
    }
  }
  for (const space of data.spaces)
    group(space.name, 1, () => {
      const fav = profileFor(data, space).favorites
      if (fav.length) group('Favorites', 2, () => write(fav, 3))
      write(space.pinned, 2)
      if (space.today.length)
        group('Today', 2, () => {
          for (let i = 0; i < space.today.length;) {
            const start = i++
            const header = tabById(data, space.today[start])?.todayGroup
            if (!header) write([space.today[start]], 3)
            else {
              while (
                i < space.today.length &&
                tabById(data, space.today[i])?.todayGroup?.id === header.id
              )
                i++
              group(header.title, 3, () => write(space.today.slice(start, i), 4))
            }
          }
        })
    })
  out.push('</DL><p>')
  return out.join('\n') + '\n'
}
