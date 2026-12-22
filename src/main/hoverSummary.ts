import { canUseMax } from './maxPolicy'
import { clipboard, ClipboardItem, nativeImage } from 'electron'
import { webURL, sameSite } from '../shared/urls'
import { type HoverAnswer } from '../shared/hoverCard'
import type { Requests } from '../shared/bridge'
import type { WindowContext } from './windows'
import { visibleGuest } from './guests'
import { extractPassage, localAnswer } from './answerContent'
import { onDevice } from './localModel'
import { previewResource } from './publicPreview'
import { appKit } from './appKit'

const pending = new WeakMap<WindowContext, { id: string; cancel: AbortController }>()
export function stopPreview(ctx: WindowContext, id?: string) {
  const operation = pending.get(ctx)
  if (operation && (id === undefined || operation.id === id)) {
    operation.cancel.abort()
    pending.delete(ctx)
  }
}
const blocked: HoverAnswer = { kind: 'blocked' }
export async function hoverSummary(
  ctx: WindowContext,
  { id, url, guestId }: Requests['hoverSummary'][0],
): Promise<HoverAnswer> {
  if (ctx.options.mode !== 'browser' || !canUseMax(ctx, 'hoverCards') || !webURL(url)) return blocked
  const guest = visibleGuest(ctx, guestId)
  if (!guest) return blocked
  const source = guest.getURL()
  const origin = webURL(source)
  if (!origin) return blocked
  const cancel = new AbortController()
  pending.get(ctx)?.cancel.abort()
  pending.set(ctx, { id, cancel })
  const valid = () =>
    !ctx.window.isDestroyed() &&
    !guest.isDestroyed() &&
    guest.getURL() === source &&
    !!visibleGuest(ctx, guestId) &&
    !cancel.signal.aborted &&
    canUseMax(ctx, 'hoverCards')
  guest.once('destroyed', abort)
  function abort() {
    cancel.abort()
  }
  try {
    const session = guest.session
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(9000)])
    const response = await previewResource(session, url, signal)
    if (!response || !valid()) return blocked
    const destination = response.url
    const content = extractPassage(destination, new TextDecoder().decode(response.data))
    if (!content || !valid()) return blocked
    const { passage } = content
    if (sameSite(source, destination.href)) return { kind: 'small', title: passage.title }
    const picture = async (value: string | undefined, limit: number) => {
      if (!value || !valid()) return
      try {
        const item = await previewResource(session, value, signal, { origin: destination.origin, limit })
        if (item) return { data: item.data, type: item.type }
      } catch {
        /* A card without a banner still has its summary. */
      }
      return undefined
    }
    const question =
      origin.hostname.replace(/^www\./, '') === 'google.com'
        ? origin.searchParams.get('q')?.slice(0, 300)
        : undefined
    const [model, image, favicon] = await Promise.all([
      onDevice('preview', { ...passage, question }, valid),
      picture(content.image, 2_500_000),
      picture(content.favicon, 256_000),
    ])
    if (!valid()) return blocked
    const answer = localAnswer(source, destination.href, passage, model, question)
    return answer.kind === 'answer' ? { ...answer, image, favicon } : answer
  } catch {
    return blocked
  } finally {
    guest.removeListener('destroyed', abort)
    stopPreview(ctx, id)
  }
}

export async function copyPreview(ctx: WindowContext, input: Requests['copyPreview'][0]) {
  if (ctx.options.mode !== 'browser') return false
  if ('text' in input && input.text.length < 16_384) {
    if (appKit?.copyCard?.(Buffer.from(input.text), false)) return true
    const html = input.text
      .split('\n')
      .map((v, i) => {
        const line = v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        return i ? line : '<b>' + line + '</b>'
      })
      .join('<br>')
    await clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([input.text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ])
    return true
  }
  if (
    'image' in input &&
    input.image.startsWith('data:image/png;base64,') &&
    input.image.length < 12_000_000
  ) {
    const bitmap = nativeImage.createFromDataURL(input.image)
    if (bitmap.isEmpty()) return false
    const png = bitmap.toPNG()
    if (appKit?.copyCard?.(png, true)) return true
    await clipboard.write([
      new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) }),
    ])
    return true
  }
  return false
}
