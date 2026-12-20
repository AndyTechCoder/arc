import type { CommandChoice, CommandPlan } from './commandChoices'
import type { ChoicePreview, Requests } from '../shared/bridge'
import type { ID } from '../shared/types'
import { importPreview } from './importPreview'
import { broadcast, type WindowContext } from './windows'

const previews = importPreview<CommandPlan>(
  'command-import',
  'Choose an Arc Command Bar ranking file with saved web addresses.',
)
export const cancelChoiceImport = previews.cancel

export async function previewChoices(ctx: WindowContext, data: Buffer): Promise<ChoicePreview> {
  if (ctx.options.mode !== 'browser') throw Error('Use a regular window to import Command Bar choices.')
  const { ticket, plan } = await previews.read(ctx, data)
  return {
    ticket,
    skipped: plan.skipped,
    sources: plan.sources.map(({ name, choices }) => ({ name, count: choices.length })),
  }
}

export function importChoices(ctx: WindowContext, { ticket, targets }: Requests['importChoices'][0]) {
  const pending = previews.find(ctx, ticket)
  if (!pending?.plan) throw Error('This preview expired. Choose the Command Bar file again.')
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
