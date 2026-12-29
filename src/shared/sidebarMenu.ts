import { parsePull, repositoryChoices, sidebarPull, toggleFeedFilter, wantsTeamReviews } from './pulls'
import { badgeSite } from './favoriteBadge'
import { textIcon } from './symbols'
import type { NativeMenuItem as Entry } from './bridge'
import type { ID, Page, Space, Workspace } from './types'
import { cleanURL, displayURL, webURL } from './urls'
import {
  activePage,
  selectionContents,
  locate,
  MAX_FAVORITES,
  MAX_PANES,
  spaceById,
  tabById,
} from './workspace'

const divider: Entry = {}
function action(id: string, label: string, disabled = false): Entry {
  return { id, label, disabled }
}
function sub(label: string, submenu: Entry[]): Entry {
  return { label, submenu, disabled: !submenu.length }
}

export interface SidebarMenuOptions {
  spaceId: ID
  id: ID
  ids: ID[]
  current?: ID
  playing: Set<ID>
  loaded?: boolean
  option?: boolean
  pullStatus?: { label: string; loading: boolean }
  mainSpaces?: Pick<Space, 'id' | 'name' | 'icon'>[]
}

// Use visual order even if the last row was picked before the first one.
export function archiveRange(today: ID[], selection: ID[], where: 'above' | 'below' | 'others') {
  const picked = new Set(selection)
  if (where === 'others') return today.filter((id) => !picked.has(id))
  const at =
    where === 'above'
      ? today.findIndex((id) => picked.has(id))
      : today.findLastIndex((id) => picked.has(id))
  return at === -1 ? [] : where === 'above' ? today.slice(0, at) : today.slice(at + 1)
}

// A live item can be visiting another page. The number in the menu
// belongs to its pull request, including an offline card from Arc.
export function menuPull(data: Workspace, id: ID, profileId: ID) {
  const tab = tabById(data, id)
  if (tab?.pages.length !== 1) return
  const page = tab.pages[0]
  const live = sidebarPull(data, tab, profileId)
  const link = parsePull(live ? (page.home?.url ?? page.url) : page.url)
  if (live && live.url.toLowerCase() !== link?.url.toLowerCase()) return
  return link
}

function share(page: Page, prefix = ''): Entry {
  const link = webURL(page.url)
  // macOS replaces this submenu with the native Share role. Other
  // platforms keep the pasteboard formats for the exact same target.
  return {
    ...sub('Share', [
      action(prefix + 'copy', 'Copy Link'),
      action(prefix + 'markdown', 'Copy Link as Markdown'),
    ]),
    shareURL: link ? cleanURL(page.url) : undefined,
    disabled: !link,
  }
}

export function sidebarMenu(data: Workspace, options: SidebarMenuOptions): Entry[] {
  const { spaceId, id, ids, current, mainSpaces, playing, option } = options
  const item = data.items[id]
  const pos = locate(data, id, spaceId)
  if (!pos || !item || !ids.length) return []
  const space = spaceById(data, spaceId)
  const today = ids.every((key) => space.today.includes(key))
  const favorite = pos.zone === 'favorites'
  const selected = current === id
  const many = ids.length > 1
  const nested = selectionContents(data, ids)
  const pages = nested.flatMap((i) => tabById(data, i)?.pages ?? [])
  const canShare = pages.some((p) => webURL(p.url))
  const spaces = mainSpaces ?? data.spaces
  const destinations = spaces.map((sp) => ({
    id: (mainSpaces ? 'main:' : 'space:') + sp.id,
    label: (textIcon(sp.icon) + '  ' + sp.name).trim(),
    checked: mainSpaces ? undefined : sp.id === spaceId,
  }))
  const move = sub(
    'Move to',
    favorite && !many
      ? [
          sub(
            'Profile',
            data.profiles.map((profile) => ({
              ...action(
                'profile:' + profile.id,
                profile.name,
                profile.favorites.length >= MAX_FAVORITES && profile.id !== space.profileId,
              ),
              checked: space.profileId === profile.id,
            })),
          ),
        ]
      : [...destinations, ...(mainSpaces ? [] : [divider, action('moveNew', 'New Space…')])],
  )
  const duplicate = action('duplicate', 'Duplicate')
  const icon = action('icon', 'Change Icon…', many)
  const rename = action('rename', 'Rename…')
  const audio = (targets: Page[], prefix = '') =>
    action(
      prefix + 'mute',
      targets.some((p) => p.muted) ? 'Unmute' : 'Mute',
      !targets.some((p) => p.muted || playing.has(p.id)),
    )
  function badge(page: Page): Entry[] {
    const site = favorite && !many && badgeSite(page)
    if (!site) return []
    const profile = data.profiles.find((p) => p.id === space.profileId)
    return [
      {
        ...action('badge:' + page.id, 'Show Unread Badge'),
        checked: !profile?.badgingDisabledHosts?.includes(site.host),
      },
    ]
  }
  function archive(label: string): Entry[] {
    if (!today) return [action('remove', label)]
    const other = action(
      'others',
      'Archive Other Tabs',
      !archiveRange(space.today, ids, 'others').length,
    )
    const above = action('above', 'Archive Tabs Above', !archiveRange(space.today, ids, 'above').length)
    return option
      ? [other, above]
      : [
          { ...action('close', label), optionId: other.disabled ? null : other.id },
          {
            ...action('below', 'Archive Tabs Below', !archiveRange(space.today, ids, 'below').length),
            optionId: above.disabled ? null : above.id,
          },
        ]
  }
  if (many) {
    const tabsOnly = ids.every((key) => data.items[key]?.kind === 'tab')
    const sameZone = tabsOnly && ids.every((key) => locate(data, key, spaceId)?.zone === pos.zone)
    return [
      action('copy', 'Copy Links', !pages.length),
      action('share', 'Share ' + ids.length + ' Items…', !canShare),
      divider,
      ...(sameZone ? [icon, audio(pages), divider] : []),
      action('split', 'Open in Split View', !tabsOnly || pages.length > MAX_PANES),
      ...(sameZone ? [duplicate] : []),
      move,
      ...(mainSpaces ? [] : [action('group', 'New Folder with ' + ids.length + ' Items')]),
      divider,
      ...(tabsOnly ? archive(today ? 'Archive Tabs' : 'Archive Items') : [action('remove', 'Delete')]),
    ]
  }
  if (item.kind === 'folder') {
    const repos = item.github ? repositoryChoices(data, item) : []
    const filters = repos.length
      ? [
          sub('Repositories', [
            ...repos.map(({ name, visible }) => ({
              id: 'repo:' + (visible ? 'hide:' : 'show:') + name,
              label: name,
              checked: visible,
            })),
            divider,
            action(
              'repo:all',
              'Show All Repositories',
              repos.every((r) => r.visible),
            ),
            divider,
            {
              label: 'This list is generated based on your currently active pull requests.',
              disabled: true,
            },
          ]),
        ]
      : []
    const feed = item.github
    const switches = feed
      ? (['authors', 'reviews', 'teamReviews'] as const).map((field, index) => ({
          id: 'github-filter:' + field,
          label: ['Created by Me', 'Review Requests', 'Team Review Requests'][index],
          checked: field === 'teamReviews' ? wantsTeamReviews(feed) : feed[field],
          disabled: !toggleFeedFilter(feed, field),
        }))
      : []
    const status = options.pullStatus
    return [
      ...(feed
        ? [
            {
              ...sub('Pull Requests', [
                action('refreshPulls', 'Refresh', status?.loading),
                { label: status?.label ?? 'Initializing...', disabled: true },
                divider,
                ...(filters.length ? filters : [sub('Repositories', [])]),
                ...(item.hiddenPulls?.length
                  ? [action('repo:restore-pulls', 'Show Hidden Pull Requests')]
                  : []),
                divider,
                ...switches,
                divider,
                action('liveSettings', 'Edit Live Folder…'),
              ]),
              icon: 'pullRequest' as const,
            },
            divider,
          ]
        : item.pendingGitHub
          ? [action('liveSettings', 'Reconnect GitHub Live Folder…'), divider]
          : []),
      action('share', 'Share Folder…', !canShare),
      divider,
      action('paste', 'Paste as New Tab'),
      action('newFolder', 'New Nested Folder…'),
      action('convert', 'Turn “' + item.name + '” into Space'),
      action('copy', 'Copy All Links', !pages.length),
      action('markdown', 'Copy All Links as Markdown', !pages.length),
      divider,
      icon,
      rename,
      divider,
      duplicate,
      move,
      divider,
      action('remove', item.github ? 'Delete Live Folder' : 'Delete'),
    ]
  }
  const split = item.pages.length > 1
  if (split) {
    const panes = item.pages.map((page) => {
      const prefix = 'part:' + page.id + ':'
      return sub(page.title || displayURL(page.url), [
        action(prefix + 'separate', 'Separate from Split View'),
        divider,
        share(page, prefix),
        audio([page], prefix),
        ...badge(page),
        action(prefix + 'copy', 'Copy Link'),
        action(prefix + 'markdown', 'Copy Link as Markdown'),
        divider,
        action(prefix + 'archive', 'Archive Item'),
      ])
    })
    return [
      action('share', 'Share Split View…', !canShare),
      divider,
      action('apart', 'Separate All Tabs'),
      action('add', 'Add Tab…', item.pages.length >= MAX_PANES),
      action(
        'flip',
        'Convert to ' + (item.axis === 'vertical' ? 'Horizontal' : 'Vertical') + ' Split View',
      ),
      divider,
      action('options', 'Tab Options', true),
      ...panes,
      divider,
      ...(item.icon || item.name ? [action('resetInfo', 'Reset Name and Icon')] : []),
      icon,
      rename,
      divider,
      duplicate,
      move,
      divider,
      ...archive(favorite ? 'Remove Favorite' : 'Archive Item'),
      ...(!today && (selected || (favorite && options.loaded))
        ? [action('close', favorite ? 'Close Tab' : 'Close')]
        : []),
    ]
  }
  const page = activePage(item)
  const active = current && tabById(data, current)
  const pull = menuPull(data, id, space.profileId)
  return [
    action('copy', 'Copy Link'),
    ...(pull ? [action('copyPullNumber', 'Copy PR #' + pull.number)] : []),
    share(page),
    divider,
    icon,
    rename,
    audio([page]),
    ...badge(page),
    ...(selected && webURL(page.url) ? [action('boost', 'Customize Page…')] : []),
    ...(!today
      ? [
          sub('Edit Pinned Page', [
            action(
              'replace',
              'Replace Pinned URL with Current',
              !page.home || page.home.url === page.url,
            ),
            action('edit', 'Edit…'),
          ]),
        ]
      : []),
    divider,
    action(
      'split',
      selected ? 'Add Split View' : 'Open in Split View',
      !!active && active.pages.length >= MAX_PANES,
    ),
    duplicate,
    move,
    divider,
    ...(favorite && (selected || options.loaded) ? [action('close', 'Close Tab')] : []),
    ...archive(today ? 'Archive Tab' : favorite ? 'Remove Favorite' : 'Remove Pin'),
  ]
}
