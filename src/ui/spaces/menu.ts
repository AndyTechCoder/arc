import type { ID } from '../../shared/types'
import { spaceMenu, type SpaceOrigin } from '../../shared/spaceMenu'
import { optionalSpaceHeader } from '../../shared/workspace'
import { get, notifyError, present, request, update } from '../store'
import { editItem, focusSpace } from '../browser/navigation'
import { createFolder, execute } from '../browser/actions'
import { deleteSpace } from './Spaces'

export async function openSpaceMenu(
  id: ID,
  origin: SpaceOrigin,
  anchor: Element,
  point?: { x: number; y: number },
) {
  const { data } = get()
  const space = data.spaces.find((s) => s.id === id)
  if (!space) return
  const heading = anchor.closest('.space-heading')
  const card = anchor.closest('.manager-card')
  heading?.classList.add('showing-menu')
  try {
    const choice = await request('menu', { items: spaceMenu(data, space, origin), point })
    const state = get()
    const actual = state.data.spaces.find((s) => s.id === id)
    if (!actual || !choice) return
    switch (choice) {
      case 'icon': {
        const icon =
          card?.querySelector('.manager-emoji') ??
          (id === state.spaceId ? document.querySelector('.space-heading .space-icon') : null)
        present({ kind: 'icon', space: true, id }, icon ?? anchor)
        break
      }
      case 'rename':
        if (origin === 'header') editItem(id, true)
        else present({ kind: 'spaceDialog', id, action: 'rename' })
        break
      case 'toggleHeader':
        if (optionalSpaceHeader(state.data, actual))
          update((s) => {
            s.data.settings.showSingleSpaceHeader = !data.settings.showSingleSpaceHeader
          })
        break
      case 'theme': {
        const bounds = card?.getBoundingClientRect()
        const position = bounds
          ? { x: bounds.right, y: bounds.top + 25 }
          : {
              x: state.layout.sidebarHidden ? 7 : Math.min(state.layout.sidebarWidth, innerWidth / 2),
              y: (await request('pointer', undefined)).y,
            }
        if (!bounds && state.spaceId !== id) focusSpace(id)
        present({ kind: 'theme', spaceId: id }, { ...position, width: 0, height: 0 })
        break
      }
      case 'newProfile':
        present({ kind: 'profile', spaceId: id, create: true })
        break
      case 'folder':
        if (state.library || state.spaceId !== id) focusSpace(id)
        createFolder(undefined, [])
        break
      case 'github':
        present({ kind: 'github', spaceId: id })
        break
      case 'share':
        present({ kind: 'shareGroup', ids: [], space: id })
        break
      case 'manage':
        execute('manageSpaces')
        break
      case 'delete':
        if (!deleteSpace(data, id)) present({ kind: 'spaceDialog', id, action: 'delete' })
        break
      default:
        if (choice.startsWith('profile:') && choice.slice(8) !== actual.profileId)
          present({ kind: 'profile', spaceId: id, profileId: choice.slice(8) })
        if (choice.startsWith('export:'))
          present({ kind: 'spaceDialog', id, action: 'export', to: choice.slice(7) })
    }
  } catch (error) {
    notifyError(error)
  } finally {
    heading?.classList.remove('showing-menu')
  }
}
