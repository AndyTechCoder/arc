import { maxEnabled } from '../../shared/max'
import { fileHint } from '../../shared/localFile'
import { insertResults } from '../../shared/instantLinks'
import { uid, selectTab } from '../../shared/workspace'
import { current, get, hidePanel, organize, request, selectInWindow, update, wake } from '../store'
import { focusContent, openURL, revealItem } from '../browser/navigation'

export function startInstant(query: string, alternative = false) {
  if (!maxEnabled(get(), 'instantLinks') || fileHint(query)) return
  if (alternative) {
    openURL('https://www.perplexity.ai/search?q=' + encodeURIComponent(query))
    return
  }
  const { space, profile } = current()
  const input = { ticket: uid(), spaceId: space.id, profileId: profile.id, query }
  update((s) => {
    hidePanel(s)
    s.instant = { ...input, active: true }
    s.sidebarReveal = { spaceId: space.id, id: input.ticket }
  })
  focusContent()
  const fail = () =>
    update((s) => {
      if (s.instant?.ticket === input.ticket) s.instant.failed = true
    })
  void request('instantLinks', input)
    .then((result) => {
      if (get().instant?.ticket !== input.ticket) return
      if (!result?.links.length) {
        fail()
        return
      }
      let focus = false
      organize('Open Instant Links', (s) => {
        const job = s.instant
        if (!job || job.ticket !== input.ticket) return
        const created = insertResults(s.data, space.id, result)
        if (!created) {
          job.failed = true
          return
        }
        focus = job.active && s.spaceId === space.id && !s.panel && !s.library && !s.peek && !s.editing
        s.instant = undefined
        if (created.folderId) revealItem(s, created.first, space.id)
        if (focus) {
          selectTab(s.data, created.first, space.id)
          selectInWindow(s, created.first, space.id)
        }
        for (const tab of created.rows) for (const page of tab.pages) wake(s, page, profile.id)
      })
      if (focus) focusContent()
    })
    .catch(fail)
}
