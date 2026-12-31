import { contextBridge } from 'electron'

// The extension host freezes the chrome namespace as soon as it has
// populated its built-in modules. Reserve only the declared extension
// modules before that point. The later API preload installs its methods.
function reserve() {
  const url = globalThis.location
  if (url?.protocol !== 'chrome-extension:') return
  const api = globalThis.chrome
  if (api?.runtime?.id !== url.hostname || !Object.isExtensible(api)) return
  const manifest = api.runtime.getManifest()
  if (!api.webNavigation && manifest.optional_permissions?.includes('webNavigation'))
    Object.assign(api, { webNavigation: {} })
  if (
    !api.tts &&
    (manifest.permissions?.includes('tts') ||
      (manifest.manifest_version === 3 && manifest.optional_permissions?.includes('tts')))
  )
    Object.assign(api, { tts: {} })
  if (!api.declarativeContent && manifest.permissions?.includes('declarativeContent'))
    Object.assign(api, { declarativeContent: {} })
  if (
    !api.tabGroups &&
    (manifest.permissions?.includes('tabGroups') || manifest.optional_permissions?.includes('tabGroups'))
  )
    Object.assign(api, { tabGroups: {} })
  if (!api.omnibox && manifest.omnibox?.keyword) Object.assign(api, { omnibox: {} })
  for (const key of ['search', 'browsingData', 'pageCapture'] as const) {
    if (!api[key] && manifest.permissions?.includes(key)) Object.assign(api, { [key]: {} })
    else if (!api[key] && manifest.optional_permissions?.includes(key)) {
      // The host freezes chrome before the API preload runs. Reserve an
      // accessor now, then install its visibility check exactly once.
      let lookup: (() => unknown) | undefined
      Object.defineProperty(api, key, {
        enumerable: true,
        get: () => lookup?.(),
        set: (resolve: () => unknown) => {
          lookup ??= resolve
        },
      })
    }
  }
  if (
    !api.topSites &&
    (manifest.permissions?.includes('topSites') || manifest.optional_permissions?.includes('topSites'))
  )
    Object.assign(api, { topSites: {} })
  if (
    !api.privacy &&
    (manifest.permissions?.includes('privacy') || manifest.optional_permissions?.includes('privacy'))
  )
    Object.assign(api, { privacy: { network: {}, websites: {} } })
  if (
    !api.fontSettings &&
    (manifest.permissions?.includes('fontSettings') ||
      manifest.optional_permissions?.includes('fontSettings'))
  )
    Object.assign(api, { fontSettings: {} })
  if (
    !api.contentSettings &&
    (manifest.permissions?.includes('contentSettings') ||
      manifest.optional_permissions?.includes('contentSettings'))
  )
    Object.assign(api, { contentSettings: {} })
  if (
    !Reflect.has(api, 'readingList') &&
    ((manifest.permissions as readonly string[] | undefined)?.includes('readingList') ||
      (manifest.optional_permissions as readonly string[] | undefined)?.includes('readingList'))
  )
    Object.assign(api, { readingList: {} })
  if (
    !api.bookmarks &&
    (manifest.permissions?.includes('bookmarks') || manifest.optional_permissions?.includes('bookmarks'))
  )
    Object.assign(api, { bookmarks: {} })
  if (
    !api.sessions &&
    (manifest.permissions?.includes('sessions') || manifest.optional_permissions?.includes('sessions'))
  )
    Object.assign(api, { sessions: {} })
  if (
    !api.history &&
    (manifest.permissions?.includes('history') || manifest.optional_permissions?.includes('history'))
  )
    Object.assign(api, { history: {} })
  if (
    !api.sidePanel &&
    manifest.manifest_version === 3 &&
    (manifest.permissions?.includes('sidePanel') || manifest.optional_permissions?.includes('sidePanel'))
  )
    Object.assign(api, { sidePanel: {} })
}

if (process.type === 'service-worker' || location.protocol === 'chrome-extension:') {
  if (process.contextIsolated) contextBridge.executeInMainWorld({ func: reserve })
  else reserve()
}
