import type { NativeMenuItem } from './bridge'
import type { Space, Workspace } from './types'
import { descendants, optionalSpaceHeader } from './workspace'

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Arc's menu shows six repetitions of "Home" and a single ellipsis.
// Keep emoji sequences and accents together and never edit the saved name.
export function spaceMenuTitle(name: string) {
  const title = name.replace(/[\t\r\n]+/g, ' ')
  let count = 0
  for (const { index } of letters.segment(title)) {
    if (count++ === 24) return title.slice(0, index) + '…'
  }
  return title
}

export type SpaceOrigin = 'header' | 'sidebar' | 'dock' | 'library'
export function githubFolder(data: Workspace, space: Space) {
  for (const id of descendants(data, space.pinned)) {
    const item = data.items[id]
    if (item?.kind === 'folder' && item.github) return item
  }
  return undefined
}
export function spaceMenu(data: Workspace, space: Space, origin: SpaceOrigin): NativeMenuItem[] {
  return [
    { id: 'icon', label: 'Change Space Icon…' },
    { id: 'rename', label: 'Rename Space…' },
    { id: 'theme', label: 'Edit Theme Color…' },
    ...(optionalSpaceHeader(data, space)
      ? [
          {
            id: 'toggleHeader',
            label: data.settings.showSingleSpaceHeader ? 'Hide Space Header' : 'Show Space Header',
          },
        ]
      : []),
    {
      label: 'Set Profile',
      submenu: [
        ...data.profiles.map((p) => ({
          id: 'profile:' + p.id,
          label: p.name,
          checked: p.id === space.profileId,
        })),
        {},
        { id: 'newProfile', label: 'New Profile…' },
      ],
    },
    {},
    { id: 'folder', label: 'New Folder' },
    {
      label: 'Live Folders',
      submenu: [{ label: 'GitHub', id: 'github', checked: !!githubFolder(data, space) }],
    },
    {},
    { id: 'share', label: 'Share Space…' },
    {
      label: 'Export “' + space.name + '” into Folder',
      submenu: data.spaces.map((dest) => ({
        id: 'export:' + dest.id,
        label: dest.name,
        disabled: dest.id === space.id,
      })),
    },
    {},
    ...(origin === 'library' ? [] : [{ id: 'manage', label: 'Manage Spaces…' }, {}]),
    { id: 'delete', label: 'Delete Space', disabled: data.spaces.length < 2 },
  ]
}
