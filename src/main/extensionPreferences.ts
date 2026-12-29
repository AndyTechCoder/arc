import { produceWithPatches } from 'immer'
import { broadcast, type WindowContext } from './windows'
import { knownBlocker } from '../shared/contentBlocking'

export function restoreContentBlocker(
  ctx: WindowContext,
  profileId: string,
  enabled: { id: string; name: string }[],
) {
  const store = ctx.shared
  const [, patches] = produceWithPatches(store.data, (data) => {
    const profile = data.profiles.find((p) => p.id === profileId)
    // Re-evaluate the selected extension too. Older versions could
    // mistakenly leave the built-in filters off for JSON Formatter.
    if (
      profile?.useExtensionBlocker &&
      !enabled.some((item) => item.id === profile.useExtensionBlocker && knownBlocker(item))
    )
      delete profile.useExtensionBlocker
  })
  if (patches.length && !store.commit(store.revision, patches))
    broadcast(store, 'patch', { revision: store.revision, patches })
}

// A pin is a workspace preference. Loading an existing package at startup,
// refreshing it or turning it back on must never create another pin.
export function changeExtensionPin(ctx: WindowContext, profileId: string, id: string, install: boolean) {
  const store = ctx.shared
  const [, patches] = produceWithPatches(store.data, (data) => {
    const profile = data.profiles.find((p) => p.id === profileId)
    if (!profile) return
    if (install) {
      if (!profile.pinNewExtensions) return
      const pins = (profile.pinnedExtensions ??= [])
      if (!pins.includes(id)) pins.push(id)
    } else {
      const pins = profile.pinnedExtensions
      if (pins?.includes(id)) pins.splice(pins.indexOf(id), 1)
      for (const saved of [profile.extensionShortcuts, profile.importedGlobalShortcuts]) {
        if (!saved) continue
        for (const name of Object.keys(saved)) {
          if (name === id || name.startsWith(id + ':')) delete saved[name]
        }
      }
    }
  })
  if (patches.length && !store.commit(store.revision, patches))
    broadcast(store, 'patch', { revision: store.revision, patches })
}
