import { dialog } from 'electron'
import type { Requests } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { littleSpace } from '../shared/workspace'
import { littleAddress, visibleGuest } from './guests'
import { confirmPages } from './unload'
import type { WindowContext } from './windows'

const pending = new WeakSet<WindowContext>()
const bypass = 'skip-little-profile-confirmation'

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
      const answer = await dialog.showMessageBox(ctx.window, {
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
