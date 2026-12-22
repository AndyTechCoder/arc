import { produceWithPatches } from 'immer'
import { switchChanges, type ArcSettingsPreview } from '../shared/arcPreferences'
import type { Requests } from '../shared/bridge'
import { uid } from '../shared/workspace'
import { littleShortcut } from '../shared/commands'
import { availableSettings } from './maxPolicy'
import { readArcPreferences } from './preferenceReader'
import { broadcast, type WindowContext } from './windows'

const previews = new WeakMap<WindowContext, ArcSettingsPreview & { expires: number }>()

export function previewSettings(ctx: WindowContext, data: Buffer): ArcSettingsPreview {
  if (ctx.options.mode !== 'browser') throw Error('Use a regular window to import settings.')
  const preview = { ticket: uid(), ...readArcPreferences(data) }
  preview.values = availableSettings(preview.values)
  previews.set(ctx, { ...preview, values: { ...preview.values }, expires: Date.now() + 10 * 60_000 })
  return preview
}

export function cancelSettings(ctx: WindowContext, ticket?: string) {
  if (ticket === undefined || previews.get(ctx)?.ticket === ticket) previews.delete(ctx)
}

export function importSettings(
  ctx: WindowContext,
  { ticket, selected }: Requests['importSettings'][0],
  register: (enable: boolean) => boolean,
): number {
  const preview = previews.get(ctx)
  if (
    ctx.options.mode !== 'browser' ||
    !preview ||
    preview.ticket !== ticket ||
    preview.expires <= Date.now() ||
    !Array.isArray(selected)
  )
    throw Error('This preview expired. Choose the preferences file again.')
  // The renderer can choose a subset, never the saved values or new keys.
  const { store } = ctx
  const { values } = preview
  const changes = switchChanges(store.data.settings, availableSettings(values)).filter((name) =>
    selected.includes(name),
  )
  const [, patches] = produceWithPatches(store.data, (draft) => {
    for (const name of changes) draft.settings[name] = values[name]!
  })
  const shortcut = changes.includes('globalLittle')
  if (
    shortcut &&
    values.globalLittle &&
    !littleShortcut(store.data.settings.shortcuts, process.platform === 'darwin')
  )
    throw Error('Assign a Little Arc shortcut with a modifier in Settings first.')
  if (shortcut && !register(values.globalLittle!))
    throw Error(
      'Another app is using the Little Arc shortcut. Deselect it to import the other settings.',
    )
  if (patches.length) {
    if (store.commit(store.revision, patches)) {
      if (shortcut) register(store.data.settings.globalLittle)
      throw Error('Couldn’t save your settings. Try again.')
    }
    broadcast(store, 'patch', { revision: store.revision, patches })
  }
  previews.delete(ctx)
  return changes.length
}
