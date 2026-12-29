import type { Download } from '../shared/types'
import type { DownloadOp } from '../shared/bridge'
import { askApplication } from './browserQuestions'
import type { WindowContext } from './windows'

// Only a browser-owned warning can release the transfer. No permission
// is remembered for another download, origin or Profile.
export function downloadReview(owner: WindowContext, data: Download, host: string) {
  let answer!: (ctx?: WindowContext) => void
  const decision = new Promise<WindowContext | undefined>((resolve) => {
    answer = resolve
  })
  let asking = false
  let done = false
  function finish(ctx?: WindowContext) {
    if (done) return
    done = true
    answer(ctx)
  }
  async function respond(ctx: WindowContext, action: DownloadOp) {
    if (done || owner.library !== ctx.library || ctx.window.isDestroyed()) return
    if (asking || action !== 'review' || !ctx.window.isFocused()) return
    const profile = ctx.store.data.profiles.find((p) => p.id === data.profileId)
    if (!profile) return finish()
    asking = true
    const clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    try {
      const result = await askApplication(ctx.window, {
        type: 'warning',
        message: 'Insecure download blocked',
        detail:
          'This site isn’t using a secure connection and the file may have been tampered with.' +
          '\n\n' +
          host +
          '\n' +
          clean(data.name) +
          '\n' +
          clean(profile.name),
        buttons: ['Discard', 'Download insecure file'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (result.response === 1 && !ctx.window.isDestroyed()) finish(ctx)
    } finally {
      finish()
    }
  }
  return { decision, respond, discard: () => finish() }
}
