import { articleURL } from '../../shared/readingList'
import { bookmarkPNG } from '../../shared/bookmarks'
import { current, get, notifyError, request, toast, update } from '../store'

export function savableArticle() {
  const { page, profile, status } = current()
  if (!page || (status && status.profileId !== profile.id)) return
  try {
    return {
      url: articleURL(page.url),
      title: page.title,
      icon: bookmarkPNG(page.favicon) ? page.favicon : undefined,
    }
  } catch {
    return
  }
}

export function closeArticles() {
  update((s) => {
    s.readingProfile = undefined
  })
}

export function showArticles(profileId = current().profile.id) {
  const { options, extensionPanel } = get()
  if (!['browser', 'blank'].includes(options.mode) || current().profile.id !== profileId) return
  if (extensionPanel?.profileId === profileId)
    void request('extensionPanel', { op: 'close', key: extensionPanel.key }).catch(notifyError)
  update((s) => {
    s.readingProfile = profileId
    s.library = undefined
  })
}

export async function saveArticle(quiet = false) {
  const { profile } = current()
  const item = savableArticle()
  if (!item || !['browser', 'blank'].includes(get().options.mode)) return
  try {
    const reply = await request('readingList', { profileId: profile.id, op: { kind: 'save', ...item } })
    if (!quiet && current().profile.id === profile.id && get().readingProfile !== profile.id)
      toast(reply === 'existing' ? 'Already in Reading List' : 'Added to Reading List', 'Show', () =>
        showArticles(profile.id),
      )
  } catch (error) {
    if (current().profile.id === profile.id) notifyError(error)
  }
}
