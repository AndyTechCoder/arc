import type { ContextMenuParams } from 'electron'

type Key = string | number
type Kind = chrome.contextMenus.ContextItemType
type Context = chrome.contextMenus.ContextType
type Site = Pick<
  ContextMenuParams,
  'pageURL' | 'frameURL' | 'linkURL' | 'srcURL' | 'selectionText' | 'mediaType' | 'isEditable'
> & {
  frameId: number
}
export type MenuSite = Site | 'action'

export interface ExtensionMenuItem {
  id: Key
  parentId?: Key
  type: Kind
  title: string
  checked: boolean
  visible: boolean
  enabled: boolean
  contexts: Context[]
  targetUrlPatterns?: string[]
  documentUrlPatterns?: string[]
}
export interface MenuBranch {
  item: ExtensionMenuItem
  children: MenuBranch[]
}

const contexts = new Set<Context>([
  'all',
  'page',
  'frame',
  'selection',
  'link',
  'editable',
  'image',
  'video',
  'audio',
  'action',
  'browser_action',
  'page_action',
  'launcher',
])

function key(input: unknown): Key {
  if (
    (typeof input === 'string' && input.length && input.length <= 2048) ||
    (typeof input === 'number' && Number.isSafeInteger(input) && input >= 0)
  )
    return input
  throw Error('Invalid menu item ID.')
}

// Chrome match patterns apply to a URL's path and query, excluding its
// fragment. Match literal segments without interpreting pattern text as
// regular expressions. The hostname wildcard includes the apex domain.
function pathMatches(glob: string, value: string) {
  const segments = glob.split('*')
  if (segments.length === 1) return glob === value
  const prefix = segments[0]
  const suffix = segments.at(-1)!
  if (!value.startsWith(prefix) || !value.endsWith(suffix)) return false
  let offset = prefix.length
  for (const segment of segments.slice(1, -1)) {
    if (!segment) continue
    const index = value.indexOf(segment, offset)
    if (index < 0) return false
    offset = index + segment.length
  }
  return offset + suffix.length <= value.length
}

function parsePattern(pattern: string) {
  const parts = /^(\*|https?|ftp|file):\/\/([^/]*)(\/.*)$/i.exec(pattern)
  if (!parts) return
  const [, scheme, authority, glob] = parts
  if (scheme === 'file' && !authority) return { scheme, host: '', glob }
  if (authority === '*') return { scheme, host: '*', glob }
  const wildcard = authority.startsWith('*.')
  const literal = wildcard ? authority.slice(2) : authority
  if (!literal || /[\s\\*?#@]/.test(literal)) return
  const url = URL.parse('https://' + literal)
  if (!url || url.port || url.username || url.password) return
  return { scheme: scheme.toLowerCase(), host: url.hostname, wildcard, glob }
}

function patterns(value: unknown) {
  if (
    !Array.isArray(value) ||
    value.length > 256 ||
    !value.every(
      (pattern) =>
        typeof pattern === 'string' &&
        pattern.length <= 2048 &&
        (pattern === '<all_urls>' || !!parsePattern(pattern)),
    )
  )
    throw Error('Invalid menu URL pattern.')
  return value as string[]
}

export function menuMatchesURL(list: string[] | undefined, target: string) {
  if (!list?.length) return true
  const site = URL.parse(target)
  if (!site) return false
  return list.some((pattern) => {
    if (pattern === '<all_urls>') return /^(https?|ftp|file|data):$/.test(site.protocol)
    const p = parsePattern(pattern)
    if (!p || (p.scheme === '*' ? !/^https?:$/.test(site.protocol) : site.protocol !== p.scheme + ':'))
      return false
    if (
      p.host !== '*' &&
      p.host !== site.hostname &&
      !(p.wildcard && site.hostname.endsWith('.' + p.host))
    )
      return false
    return pathMatches(p.glob, site.pathname + site.search)
  })
}

function matches(item: ExtensionMenuItem, site: MenuSite) {
  const has = (context: Context) => item.contexts.includes(context)
  if (site === 'action') return has('action') || has('browser_action') || has('page_action')
  if (!menuMatchesURL(item.documentUrlPatterns, site.frameURL || site.pageURL)) return false
  if (
    has('all') ||
    (has('frame') && site.frameId !== 0) ||
    (has('selection') && site.selectionText) ||
    (has('editable') && site.isEditable)
  )
    return true
  if (site.linkURL && has('link') && menuMatchesURL(item.targetUrlPatterns, site.linkURL)) return true
  const media = site.mediaType
  if (media === 'video' || media === 'image' || media === 'audio')
    return has(media) && menuMatchesURL(item.targetUrlPatterns, site.srcURL)
  return has('page') && media === 'none' && !site.linkURL && !site.selectionText && !site.isEditable
}

export function menuText(title: string, selection = '') {
  const text = selection.replace(/\s+/g, ' ').trim()
  const short = text.length <= 50 ? text : text.slice(0, 49).trimEnd() + '…'
  return title
    .replace(/%s/g, () => short)
    .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
    .slice(0, 512)
    .replaceAll('&', '&&')
}

function sizeOf(item: ExtensionMenuItem) {
  // A click can toggle a checkmark without changing the quota.
  return JSON.stringify({ ...item, checked: false }).length
}

// One extension, one Profile. Validate each change against its current
// tree before applying it, including parent moves and radio boundaries.
export class ExtensionMenuItems {
  private entries = new Map<Key, ExtensionMenuItem>()
  private size = 0

  // Keep the hierarchy when a parent moves after its children in the map.
  // Restoring uses the same checks as a fresh registration.
  snapshot() {
    const groups = new Map<Key | undefined, ExtensionMenuItem[]>()
    for (const row of this.entries.values()) {
      const group = groups.get(row.parentId) ?? []
      group.push(row)
      groups.set(row.parentId, group)
    }
    const items: ExtensionMenuItem[] = []
    function visit(parent?: Key) {
      for (const row of groups.get(parent) ?? []) {
        items.push(row)
        visit(row.id)
      }
    }
    visit()
    return items
  }

  static restore(rows: unknown) {
    const items = new ExtensionMenuItems()
    if (!Array.isArray(rows) || rows.length > 1000) return items
    try {
      for (const row of rows) items.change('create', row.id, row)
      return items
    } catch {
      return new ExtensionMenuItems()
    }
  }

  private height(id: Key): number {
    return 1 + Math.max(0, ...this.children(id).map((row) => this.height(row.id)))
  }

  private children(parentId?: Key) {
    return [...this.entries.values()].filter((item) => item.parentId === parentId)
  }

  private radioGroups(parentId?: Key, selected?: Key) {
    let group: ExtensionMenuItem[] = []
    const finish = () => {
      if (!group.length) return
      const on = group.find((i) => i.id === selected) ?? group.find((i) => i.checked) ?? group[0]
      for (const item of group) item.checked = item === on
      group = []
    }
    for (const item of this.children(parentId)) {
      if (item.type === 'radio') group.push(item)
      else finish()
    }
    finish()
  }

  private removeTree(id: Key) {
    for (const child of this.children(id)) this.removeTree(child.id)
    this.size -= sizeOf(this.entries.get(id)!)
    this.entries.delete(id)
  }

  change(op: unknown, rawId?: unknown, data?: unknown) {
    if (op === 'removeAll') {
      this.size = 0
      return this.entries.clear()
    }
    const id = key(rawId)
    const current = this.entries.get(id)
    if (op === 'create') {
      if (current) throw Error('Duplicate menu item ID.')
      if (this.entries.size >= 1000) throw Error('Too many menu items.')
    } else if (!current) throw Error('Menu item does not exist.')
    if (op === 'remove') {
      this.removeTree(id)
      return this.radioGroups(current?.parentId)
    }
    if ((op !== 'create' && op !== 'update') || !data || typeof data !== 'object' || Array.isArray(data))
      throw Error('Invalid menu options.')
    const input = data as chrome.contextMenus.CreateProperties
    const item: ExtensionMenuItem = current
      ? { ...current }
      : {
          id,
          title: '',
          type: 'normal',
          contexts: ['page'],
          checked: false,
          enabled: true,
          visible: true,
        }
    if (input.type !== undefined) {
      if (!['normal', 'radio', 'checkbox', 'separator'].includes(input.type))
        throw Error('Unknown menu item type.')
      item.type = input.type
    }
    if (input.title !== undefined) {
      if (typeof input.title !== 'string' || input.title.length > 4096)
        throw Error('Invalid menu title.')
      item.title = input.title
    }
    if (item.type !== 'separator' && !item.title) throw Error('Menu items need a title.')
    if (input.contexts !== undefined) {
      const list = Array.isArray(input.contexts) ? input.contexts : [input.contexts]
      if (!list.length || list.length > 32 || !list.every((c) => contexts.has(c)))
        throw Error('Invalid menu context.')
      item.contexts = [...new Set(list)]
    }
    for (const flag of ['checked', 'enabled', 'visible'] as const) {
      const value = input[flag]
      if (value !== undefined) {
        if (typeof value !== 'boolean') throw Error('Invalid menu flag.')
        item[flag] = value
      }
    }
    for (const field of ['documentUrlPatterns', 'targetUrlPatterns'] as const)
      if (input[field] !== undefined) item[field] = patterns(input[field])
    if (input.parentId !== undefined) {
      item.parentId = key(input.parentId)
      let parent = this.entries.get(item.parentId)
      if (!parent || parent.type !== 'normal') throw Error('Invalid parent menu.')
      let depth = 0
      while (parent) {
        ++depth
        if (parent.id === id) throw Error('A menu cannot be its own descendant.')
        parent = parent.parentId !== undefined ? this.entries.get(parent.parentId) : undefined
      }
      if (depth + (current ? this.height(id) : 1) > 16) throw Error('Too many nested menus.')
    }
    if (item.type !== 'normal' && this.children(id).length) throw Error('This item has a submenu.')
    const size = this.size + sizeOf(item) - (current ? sizeOf(current) : 0)
    if (size > 512 * 1024) throw Error('Menu data is too large.')
    this.size = size
    if (current && current.parentId !== item.parentId) {
      this.entries.delete(id)
      this.radioGroups(current.parentId)
    }
    this.entries.set(id, item)
    this.radioGroups(item.parentId, item.type === 'radio' && item.checked ? id : undefined)
  }

  tree(site: MenuSite): MenuBranch[] {
    const groups = new Map<Key | undefined, ExtensionMenuItem[]>()
    for (const row of this.entries.values()) {
      if (!row.visible || !matches(row, site)) continue
      const group = groups.get(row.parentId) ?? []
      group.push(row)
      groups.set(row.parentId, group)
    }
    const build = (parent?: Key, depth = 0): MenuBranch[] => {
      if (depth >= 16) return []
      const items: MenuBranch[] = []
      for (const item of groups.get(parent) ?? []) {
        if (item.type === 'separator' && (!items.length || items.at(-1)?.item.type === 'separator'))
          continue
        items.push({ item, children: build(item.id, depth + 1) })
        if (parent === undefined && site === 'action' && items.length === 6) break
      }
      if (items.at(-1)?.item.type === 'separator') items.pop()
      return items
    }
    return build()
  }

  click(item: ExtensionMenuItem, site: MenuSite) {
    if (item.type === 'separator' || this.entries.get(item.id) !== item) return
    let row: ExtensionMenuItem | undefined = item
    while (row) {
      if (!row.visible || !row.enabled || !matches(row, site)) return
      row = row.parentId !== undefined ? this.entries.get(row.parentId) : undefined
    }
    const info: Record<string, unknown> = { menuItemId: item.id, editable: false }
    if (item.parentId !== undefined) info.parentMenuItemId = item.parentId
    if (item.type === 'checkbox' || item.type === 'radio') {
      info.wasChecked = item.checked
      item.checked = item.type === 'radio' || !item.checked
      info.checked = item.checked
      if (item.type === 'radio') this.radioGroups(item.parentId, item.id)
    }
    if (site !== 'action') {
      info.editable = site.isEditable
      info.pageUrl = site.pageURL
      info.frameId = site.frameId
      if (site.frameURL) info.frameUrl = site.frameURL
      if (site.linkURL) info.linkUrl = site.linkURL
      if (site.selectionText) info.selectionText = site.selectionText
      if (site.srcURL) info.srcUrl = site.srcURL
      if (site.mediaType === 'image' || site.mediaType === 'audio' || site.mediaType === 'video')
        info.mediaType = site.mediaType
    }
    return info
  }
}
