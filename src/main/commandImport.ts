import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { CommandChoice, CommandPlan } from './commandChoices'
import type { ChoicePreview, Requests } from '../shared/bridge'
import type { ID } from '../shared/types'
import { uid } from '../shared/workspace'
import { broadcast, type WindowContext } from './windows'

interface Preview {
  ticket: ID
  plan?: CommandPlan
  dispose: () => void
}
const previews = new WeakMap<WindowContext, Preview>()

export function cancelChoiceImport(ctx: WindowContext, ticket?: ID) {
  const prior = previews.get(ctx)
  if (prior && (ticket === undefined || prior.ticket === ticket)) prior.dispose()
}

// The file can contain raw searches and addresses from other Profiles.
// Parse it outside the UI. The preview contains only names and counts.
export async function previewChoices(ctx: WindowContext, data: Buffer): Promise<ChoicePreview> {
  if (ctx.options.mode !== 'browser') throw Error('Use a regular window to import Command Bar choices.')
  cancelChoiceImport(ctx)
  const ticket = uid()
  const worker = new Worker(join(__dirname, 'command-import.cjs'), {
    name: 'command-import',
    workerData: data,
  })
  const dispose = () => {
    if (previews.get(ctx) !== pending) return
    previews.delete(ctx)
    clearTimeout(timer)
    if (!ctx.window.isDestroyed()) ctx.window.off('closed', dispose)
    if (!pending.plan) void worker.terminate()
  }
  const pending: Preview = { ticket, dispose }
  const timer = setTimeout(dispose, 10 * 60_000)
  timer.unref()
  previews.set(ctx, pending)
  ctx.window.once('closed', dispose)
  try {
    const plan = await new Promise<CommandPlan | null>((resolve) => {
      worker.once('message', resolve)
      worker.once('error', () => resolve(null))
      worker.once('exit', () => resolve(null))
    })
    if (!plan || previews.get(ctx) !== pending)
      throw Error('Choose an Arc Command Bar ranking file with saved web addresses.')
    pending.plan = plan
    return {
      ticket,
      skipped: plan.skipped,
      sources: plan.sources.map(({ name, choices }) => ({ name, count: choices.length })),
    }
  } catch (error) {
    dispose()
    throw error
  }
}

export function importChoices(ctx: WindowContext, { ticket, targets }: Requests['importChoices'][0]) {
  const pending = previews.get(ctx)
  if (ctx.options.mode !== 'browser' || !pending?.plan || pending.ticket !== ticket)
    throw Error('This preview expired. Choose the Command Bar file again.')
  const { sources } = pending.plan
  if (!Array.isArray(targets) || targets.length !== sources.length)
    throw Error('Choose a Profile for each group or skip it.')
  const groups = new Map<ID, CommandChoice[]>()
  const valid = new Set(ctx.store.data.profiles.map((p) => p.id))
  for (const [index, id] of targets.entries()) {
    if (id === null) continue
    if (!valid.has(id)) throw Error('A selected Profile no longer exists. Choose another Profile.')
    const group = groups.get(id) ?? []
    group.push(...sources[index].choices)
    groups.set(id, group)
  }
  if (!groups.size) throw Error('Choose at least one Profile.')
  const count = ctx.library.importChoices(groups)
  pending.dispose()
  for (const profile of groups.keys()) broadcast(ctx.store, 'historyChanged', profile)
  return count
}
