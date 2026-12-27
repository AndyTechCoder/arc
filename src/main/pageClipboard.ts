import { clipboard, type WebContents } from 'electron'
import { guestPreferences } from './guestInfo'
import { fromGuest, send, type WindowContext } from './windows'

type Confirmation = 'Link copied' | 'Link copied to highlight' | 'Image copied' | 'Video frame copied'

function present(ctx: WindowContext, guest: WebContents) {
  return fromGuest(guest) === ctx && guestPreferences.get(guest.id)?.visible
}

// The same copy can finish after a tab switch or a native handoff. Send
// only a label, never the clipboard contents, to its originating window.
export function confirmCopy(ctx: WindowContext, guest: WebContents, label: Confirmation) {
  if (ctx.store.data.settings.clipboardConfirmations && present(ctx, guest)) send(ctx, 'toast', label)
}

export async function copyPageLink(
  ctx: WindowContext,
  guest: WebContents,
  text: string,
  label?: 'Link copied' | 'Link copied to highlight',
) {
  if (!present(ctx, guest)) return
  try {
    await clipboard.writeText(text)
    if (label) confirmCopy(ctx, guest, label)
  } catch {
    if (present(ctx, guest)) send(ctx, 'toast', 'Couldn’t copy to the clipboard.')
  }
}
