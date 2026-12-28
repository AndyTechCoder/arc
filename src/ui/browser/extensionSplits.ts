import type { Page } from '../../shared/types'
import type { SplitEdit } from '../../shared/extensionSplits'
import { applySplit } from '../../shared/extensionSplits'
import { selectTab, spaceById } from '../../shared/workspace'
import { get, hidePanel, organize, peekOn, selectInWindow, wake } from '../store'

export function editExtensionSplit(
  edit: SplitEdit,
  key: string,
  incoming?: { page: Page; active: boolean },
) {
  const { participants, profileId, position, rows } = edit
  const { spaceId } = position
  const pageId = incoming?.page.id ?? participants[0].pageId
  organize(edit.action === 'separate' ? 'Separate Split View' : 'Add Split View', (s) => {
    if (
      s.drag ||
      s.editing ||
      s.sheet ||
      s.permissions.length ||
      rows.some((id) => peekOn(s, id)) ||
      participants.some(({ pageId, guestId }) => {
        const live = s.awake[pageId]
        return !live || live.guestId !== guestId || live.profileId !== profileId || live.elsewhere
      })
    )
      return
    const selected =
      s.selected[spaceId] === undefined ? spaceById(s.data, spaceId).activeId : s.selected[spaceId]
    const result = applySplit(s.data, edit, selected, incoming?.page)
    if (!result) return
    if (incoming) {
      if (incoming.active) {
        hidePanel(s)
        selectTab(s.data, rows[0], spaceId, pageId)
        selectInWindow(s, rows[0], spaceId)
      }
      wake(s, incoming.page, profileId)
    } else if (result.selection !== selected) {
      if (s.spaceId === spaceId) selectInWindow(s, result.selection, spaceId)
      else s.selected[spaceId] = result.selection
    }
    s.awake[pageId].ticket = key
  })
  return get().awake[pageId]?.ticket === key
}
