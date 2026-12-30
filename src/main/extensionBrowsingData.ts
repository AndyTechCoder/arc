import type { Session } from 'electron'
import { askApplication } from './browserQuestions'
import { forgetDownloads } from './downloads'
import { extensionLabel } from './extensionAccess'
import { browsingRemoval, browsingSettings } from './extensionDataRequest'
import { addExtensionMethod, extensionFocused, selectedExtensionProfile } from './extensionHost'
import { trackExtensionPermission } from './extensionPermissions'
import { forgetHistory } from './forgetHistory'
import type { LibraryDB, WorkspaceStore } from './storage'
import type { WindowContext } from './windows'

export function bindExtensionBrowsingData(
  ses: Session,
  library: LibraryDB,
  store: WorkspaceStore,
  profileId: string,
  owner: () => WindowContext | undefined,
) {
  const { access } = trackExtensionPermission(ses, 'browsingData')
  const profile = () => store.data.profiles.find((p) => p.id === profileId)
  addExtensionMethod(ses, 'browsingData.settings', (ext) => {
    access(ext)
    const current = profile()
    if (!current) throw Error('Profile unavailable.')
    return browsingSettings(current.dataTimePeriod)
  })

  let pending = false
  addExtensionMethod(ses, 'browsingData.remove', async (ext, options, selection) => {
    const grant = access(ext)
    const request = browsingRemoval(options, selection)
    if (!request) return
    if (pending) throw Error('Another browsing data request is pending.')
    const ctx = owner()
    const current = profile()
    if (!ctx || ctx.library !== library || ctx.shared !== store || !current)
      throw Error('Profile unavailable.')
    const name = current.name
    const check = () => {
      grant.check()
      if (
        !selectedExtensionProfile(ctx, profileId) ||
        !extensionFocused(ctx, ses, ext.id) ||
        profile()?.name !== name
      )
        throw Error('Use an active window in this Profile first.')
    }
    check()
    pending = true
    try {
      const by = extensionLabel(ext.name) || 'Extension'
      const inProfile = extensionLabel(name) || 'Profile'
      const { response } = await askApplication(ctx.window, {
        type: 'warning',
        message: 'Allow “' + by + '” to delete browsing data in “' + inProfile + '”?',
        detail: request.detail + '\n\nExtension ID · ' + ext.id,
        buttons: ['Cancel', 'Delete Data'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (response !== 1) throw Error('Deleting browsing data was cancelled.')
      // A pending review cannot survive a change of package, permission,
      // selected Profile or window. No pre-approved deletion on later calls.
      check()
      const { since, history, downloads, web, cacheOnly, offlineOnly } = request
      // An omitted or empty mask can clear every category in Electron.
      if (web.dataTypes?.length) await ses.clearData(web)
      if (cacheOnly) {
        check()
        await ses.clearCache()
      }
      if (offlineOnly)
        for (const origin of offlineOnly) {
          check()
          await ses.clearStorageData({ origin, storages: ['cachestorage'] })
        }
      if (history || downloads) {
        check()
        if (history) forgetHistory(ctx, profileId, { since })
        if (downloads) forgetDownloads(ctx, profileId, since)
      }
    } finally {
      pending = false
    }
  })
}
