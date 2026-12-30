import { app, type Session } from 'electron'
import { produceWithPatches } from 'immer'
import { chooseEngine, defaultChoice } from '../shared/search'
import { searchOrigin, searchProvider } from '../shared/urls'
import type { ExtensionSearch, Profile } from '../shared/types'
import type { Requests } from '../shared/bridge'
import { askApplication } from './browserQuestions'
import { extensionLabel, searchOverride } from './extensionAccess'
import { broadcast, type WindowContext } from './windows'

type Replacement = NonNullable<Requests['extensions'][0]['replacement']>
const stale = () =>
  Error('The search engine or extension changed. Review the current settings and try again.')

function offer(session: Session, id: string): ExtensionSearch | undefined {
  const ext = session.extensions.getExtension(id)
  const provider = ext && searchOverride(ext.manifest, app.getLocale())
  if (!ext || !provider) return
  return { ...provider, id, extensionName: extensionLabel(ext.name) || id }
}

function edit(ctx: WindowContext, profileId: string, change: (profile: Profile) => void) {
  const store = ctx.shared
  const [, patches] = produceWithPatches(store.data, (data) => {
    const profile = data.profiles.find((p) => p.id === profileId)
    if (profile) change(profile)
  })
  if (patches.length && !store.commit(store.revision, patches))
    broadcast(store, 'patch', { revision: store.revision, patches })
}

// The extension never owns the user's saved choice. Removing it (or
// changing its template during an update) uncovers the original choice.
// Compare the whole template, even if the new URL has the same origin.
export function reconcileSearch(ctx: WindowContext, profileId: string, session: Session) {
  const old = ctx.shared.data.profiles.find((p) => p.id === profileId)?.extensionSearch
  if (old && offer(session, old.id)?.template !== old.template)
    edit(ctx, profileId, (profile) => {
      delete profile.extensionSearch
    })
}

function target(profile: Profile, replacement: Replacement) {
  const next = { ...profile, extensionSearch: undefined }
  if (replacement.value.startsWith('site:') && !replacement.template) throw stale()
  if (!chooseEngine(next, replacement.value, replacement.template)) throw stale()
  const provider = searchProvider(next)
  if (!provider) throw stale()
  return { ...provider, name: extensionLabel(provider.name) }
}

// A native sheet may stay open through changes from another window. Keep
// its decision bound to the displayed Profile, package and both endpoints.
export async function reviewSearch(
  ctx: WindowContext,
  profileId: string,
  session: Session,
  id: string,
  replacement?: Replacement,
) {
  function read() {
    const profile = ctx.shared.data.profiles.find((p) => p.id === profileId)
    const offered = offer(session, id)
    if (!profile || !offered || ctx.window.isDestroyed()) throw stale()
    const active = profile.extensionSearch
    if (
      replacement &&
      (active?.id !== id ||
        active.template !== replacement.expectedProvider ||
        active.template !== offered.template)
    )
      throw stale()
    const destination = replacement ? target(profile, replacement) : offered
    return {
      profile: extensionLabel(profile.name),
      version: session.extensions.getExtension(id)?.version,
      previous: defaultChoice(profile),
      current: searchProvider(profile)?.template,
      offered,
      destination,
    }
  }
  const decision = read()
  const { offered, destination, profile } = decision
  const origin = searchOrigin(destination.template)
  const { response } = await askApplication(ctx.window, {
    type: 'question',
    message: replacement
      ? 'Turn off “' + offered.extensionName + '”?'
      : 'Change the search engine for “' + profile + '”?',
    detail: replacement
      ? 'This extension controls the search engine in “' +
        profile +
        '”. Turning it off in this Profile will send web searches to ' +
        destination.name +
        ' (' +
        origin +
        ').'
      : '“' +
        offered.extensionName +
        '” wants to send web searches to ' +
        origin +
        '.\n\nSearches will use ' +
        offered.name +
        ' in this Profile. You can restore your previous search engine in the extension’s details.',
    buttons: ['Cancel', replacement ? 'Turn Off' : 'Change Search Engine'],
    cancelId: 0,
    defaultId: 0,
  })
  if (response !== 1) return
  const check = () => {
    if (JSON.stringify(read()) !== JSON.stringify(decision)) throw stale()
  }
  check()
  if (!replacement) {
    edit(ctx, profileId, (profile) => {
      profile.extensionSearch = offered
    })
    return
  }
  return {
    check,
    // Apply only after the installed extension was successfully disabled.
    apply() {
      edit(ctx, profileId, (profile) => {
        if (profile.extensionSearch?.id !== id) return
        delete profile.extensionSearch
        chooseEngine(profile, replacement.value, replacement.template)
      })
    },
  }
}

export function revokeSearch(ctx: WindowContext, profileId: string, id: string) {
  edit(ctx, profileId, (profile) => {
    if (profile.extensionSearch?.id === id) delete profile.extensionSearch
  })
}
