import { randomUUID } from 'node:crypto'
import type { Requests, ScriptAction } from '../../shared/bridge'
import { send, type WindowContext } from '../windows'
import { EventError } from './terms'

type Reply = Requests['scriptReply'][0]
const pending = new Map<string, { ctx: WindowContext; finish: (result: Reply) => void }>()

export function scriptReply(ctx: WindowContext, result: Reply) {
  const command = pending.get(result.ticket)
  if (command?.ctx === ctx) command.finish(result)
}

export function askWindow(ctx: WindowContext, action: ScriptAction) {
  const ticket = randomUUID()
  return new Promise<string | undefined>((resolve, reject) => {
    const cancel = () => finish({ ticket, ok: false })
    const timer = setTimeout(cancel, 20_000)
    const finish = (result: Reply) => {
      clearTimeout(timer)
      pending.delete(ticket)
      ctx.window.off('closed', cancel)
      if (result.ok) resolve(result.id)
      else reject(new EventError('The browser action was cancelled.', -128))
    }
    pending.set(ticket, { ctx, finish })
    ctx.window.once('closed', cancel)
    send(ctx, 'script', { ticket, action })
  })
}
