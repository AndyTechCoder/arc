import type { WebContents } from 'electron'
import { produceWithPatches } from 'immer'
import { askApplication } from './browserQuestions'
import { guestPreferences, launches } from './guestInfo'
import { broadcast, fromGuest, type WindowContext } from './windows'

const asking = new WeakSet<WindowContext>()

// Run only for an unclaimed F7 from the focused document. In particular,
// the Command Bar and IME conversion in a text field keep their own F7.
export async function toggleCaretBrowsing(ctx: WindowContext, guest: WebContents) {
  const { store } = ctx
  const source = launches.get(guest)
  const profile = store.data.profiles.find((p) => p.id === source?.profileId)
  if (!source || !profile || asking.has(ctx)) return
  const frame = guest.mainFrame
  const id = guest.id
  const current = () => {
    const page = guestPreferences.get(id)
    return (
      !ctx.window.isDestroyed() &&
      !guest.isDestroyed() &&
      fromGuest(guest) === ctx &&
      launches.get(guest) === source &&
      guest.mainFrame === frame &&
      page?.visible &&
      page.active
    )
  }
  if (!current()) return
  const enabled = !profile.caretBrowsing
  let remember = false
  if (enabled && !profile.skipCaretPrompt) {
    asking.add(ctx)
    try {
      const answer = await askApplication(ctx.window, {
        type: 'question',
        message: 'Turn On Caret Browsing?',
        detail: 'You can navigate pages with a text cursor. Press F7 to turn off.',
        checkboxLabel: "Don't ask me again",
        buttons: ['Turn On', 'Cancel'],
        noLink: true,
        defaultId: 0,
        cancelId: 1,
      })
      if (answer.response !== 0 || !current()) return
      remember = answer.checkboxChecked
    } finally {
      asking.delete(ctx)
    }
  }

  const [, patches] = produceWithPatches(store.data, (data) => {
    const p = data.profiles.find((item) => item.id === profile.id)
    if (!p || p.caretBrowsing !== profile.caretBrowsing || p.skipCaretPrompt !== profile.skipCaretPrompt)
      return
    p.caretBrowsing = enabled
    if (remember) p.skipCaretPrompt = true
  })
  if (patches.length && !store.commit(store.revision, patches))
    broadcast(store, 'patch', { revision: store.revision, patches })
}
