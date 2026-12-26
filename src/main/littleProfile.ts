import { askApplication } from './browserQuestions'
import type { Requests, WindowOptions } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { findPage, littleSpace, locate } from '../shared/workspace'
import { littleAddress, visibleGuest } from './guests'
import { confirmPages } from './unload'
import type { WindowContext } from './windows'

const pending = new WeakSet<WindowContext>()
const bypass = 'skip-little-profile-confirmation'

// Take just the clicked page's address. The original tab, selected split,
// history, drafts and cookies all stay in their original view.
export async function openSidebarLittle(
  ctx: WindowContext,
  pageId: string,
  open: (options: WindowOptions) => WindowContext,
) {
  const { mode } = ctx.options
  const { data } = ctx.store
  if (!['browser', 'blank', 'incognito'].includes(mode) || !data.settings.optionLittle) return
  const source = findPage(data, pageId)
  if (!source || !webURL(source.page.url)) return
  const position = locate(data, source.tab.id, ctx.state.spaceId)
  const space = data.spaces.find((item) => item.id === position?.spaceId)
  if (!space || space.id !== ctx.state.spaceId) return
  const { url } = source.page
  if (mode !== 'incognito') {
    open({
      mode: 'little',
      url,
      profileId: space.profileId,
      spaceId: mode === 'browser' ? space.id : undefined,
    })
    return
  }
  // A Little Arc is always a regular window. Generic new-window requests
  // from private pages stay private. Only this explicit transfer may exit.
  if (pending.has(ctx) || ctx.window.isDestroyed() || !ctx.window.isFocused()) return
  pending.add(ctx)
  try {
    const answer = await askApplication(ctx.window, {
      type: 'question',
      message: 'Open this page outside Incognito?',
      detail: 'Little Arc uses your regular Profile. This address can appear in your browsing history.',
      buttons: ['Open in Little Arc', 'Cancel'],
      noLink: true,
      cancelId: 1,
      defaultId: 1,
    })
    if (answer.response !== 0 || ctx.window.isDestroyed()) return
    if (findPage(ctx.store.data, pageId)?.page.url !== url) return
    open({ mode: 'little', url })
  } finally {
    pending.delete(ctx)
  }
}

export async function changeLittleProfile(
  ctx: WindowContext,
  { pageId, guestId, profileId }: Requests['littleProfile'][0],
) {
  if (ctx.options.mode !== 'little' || ctx.options.profileId === profileId || pending.has(ctx))
    return null
  const guest = visibleGuest(ctx, guestId)
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (!guest || !profile) return null
  const url = littleAddress(ctx, guest, pageId)
  const location = guest.getURL()
  const frame = guest.mainFrame
  if (!url || !webURL(url) || !webURL(location)) return null
  const active = () =>
    !ctx.promoted &&
    !ctx.window.isDestroyed() &&
    ctx.state.little?.id === pageId &&
    ctx.state.little.url === location &&
    ctx.store.data.profiles.some((p) => p.id === profileId) &&
    visibleGuest(ctx, guestId) === guest &&
    guest.mainFrame === frame &&
    guest.getURL() === location &&
    littleAddress(ctx, guest, pageId) === url
  if (!active()) return null
  pending.add(ctx)
  try {
    let remember = false
    if (!ctx.library.get(bypass, false)) {
      const answer = await askApplication(ctx.window, {
        type: 'question',
        message: 'Change Profile to “' + profile.name + '”?',
        detail:
          'Each Profile has different browser data, so this webpage might look a little different.',
        buttons: ['Change Profile', 'Cancel'],
        noLink: true,
        cancelId: 1,
        defaultId: 0,
        checkboxLabel: 'Don’t ask again',
      })
      if (answer.response !== 0 || !active()) return null
      remember = answer.checkboxChecked
    }
    if (!(await confirmPages(ctx, [pageId])) || !active()) return null
    // Record a choice only after both the user and the old document agreed.
    // No Chromium session entries or site data follow this transition.
    ctx.library.rememberProfile(url, profileId)
    if (remember) ctx.library.put(bypass, true)
    const spaceId = littleSpace(ctx.store.data, ctx.littleTarget ?? ctx.state.spaceId, profileId).id
    ctx.options.profileId = profileId
    ctx.options.spaceId = spaceId
    ctx.littleAffinity = true
    ctx.littleTarget = spaceId
    return { url, spaceId }
  } finally {
    pending.delete(ctx)
  }
}
