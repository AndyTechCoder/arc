import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { ID } from '../shared/types'
import { uid } from '../shared/workspace'
import type { WindowContext } from './windows'

interface Pending<T> {
  ticket: ID
  plan?: T
  dispose: () => void
}

// A preview belongs to one regular window, one selection and one kind of import.
// The UI receives only the summary. Confirmation uses that exact snapshot.
export function previewStore<T>() {
  const previews = new WeakMap<WindowContext, Pending<T>>()
  function cancel(ctx: WindowContext, ticket?: ID) {
    const pending = previews.get(ctx)
    if (pending && (ticket === undefined || pending.ticket === ticket)) pending.dispose()
  }
  function find(ctx: WindowContext, ticket: ID) {
    const pending = previews.get(ctx)
    return ctx.options.mode === 'browser' && pending?.ticket === ticket ? pending : undefined
  }
  function begin(ctx: WindowContext, abort?: () => void) {
    if (ctx.options.mode !== 'browser' || ctx.window.isDestroyed())
      throw Error('Use a regular window to import this file.')
    cancel(ctx)
    const ticket = uid()
    function dispose() {
      if (previews.get(ctx) !== pending) return
      previews.delete(ctx)
      clearTimeout(timer)
      if (!ctx.window.isDestroyed()) ctx.window.off('closed', dispose)
      if (!pending.plan) abort?.()
    }
    const pending: Pending<T> = { ticket, dispose }
    const timer = setTimeout(dispose, 10 * 60_000)
    timer.unref()
    previews.set(ctx, pending)
    ctx.window.once('closed', dispose)
    return pending
  }
  return { cancel, find, begin }
}

export function importPreview<T, Input = Buffer>(workerName: string, errorMessage: string) {
  const { cancel, find, begin } = previewStore<T>()
  async function read(ctx: WindowContext, data: Input) {
    let worker: Worker | undefined
    const pending = begin(ctx, () => void worker?.terminate())
    const { ticket, dispose } = pending
    const plan = await new Promise<T | null>((resolve) => {
      worker = new Worker(join(__dirname, workerName + '.cjs'), {
        name: workerName,
        workerData: data,
      })
      worker.once('message', resolve)
      worker.once('error', () => resolve(null))
      worker.once('exit', () => resolve(null))
    }).catch(() => null)
    if (!plan || find(ctx, ticket) !== pending) {
      dispose()
      throw Error(errorMessage)
    }
    pending.plan = plan
    return { plan, ticket }
  }
  return { cancel, find, read }
}
