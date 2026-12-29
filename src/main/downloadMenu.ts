import { askApplication } from './browserQuestions'
import { clipboard, shell } from 'electron'
import { basename } from 'node:path'
import { downloadItems } from '../shared/downloadMenu'
import { webURL } from '../shared/urls'
import { appKit } from './appKit'
import { checkDownload, controlDownload, downloadFile } from './downloads'
import { nativeMenu } from './menus'
import { forgetArcFile, locateArcFile } from './reconnectDownloads'
import type { WindowContext } from './windows'

// Neither the file path nor a Trash instruction comes from the renderer.
// The tray and Library provide the ID and share one native popup.
export async function downloadMenu(ctx: WindowContext, id: string) {
  const data = ctx.library.download(id)
  if (!data || !ctx.store.data.profiles.some((p) => p.id === data.profileId)) return
  const inspect = data.state === 'completed' && !!data.path && !data.imported
  const file = inspect ? await downloadFile(data) : undefined
  if (ctx.window.isDestroyed() || ctx.library.download(id)?.path !== data.path) return
  const kind = inspect ? appKit?.downloadKind?.(data.path) : undefined
  const available = typeof file === 'string' ? { ...data, path: '' } : data
  const choice = await nativeMenu(ctx, downloadItems(available, process.platform === 'darwin', kind))
  if (!choice || ctx.window.isDestroyed() || ctx.library.download(id)?.path !== data.path) return
  switch (choice) {
    case 'locate':
      return locateArcFile(ctx, data)
    case 'disconnect':
      return forgetArcFile(ctx, data)
    case 'open':
    case 'show':
    case 'remove':
    case 'pause':
    case 'resume':
    case 'review':
    case 'cancel':
      return controlDownload(ctx, id, choice)
    case 'link':
      if (webURL(data.source)) await clipboard.writeText(data.source)
      return
    case 'copy':
      await checkDownload(ctx, data)
      if (!appKit?.copyFile(data.path)) await clipboard.writeText(data.path)
      return
    case 'trash': {
      if (!data.fileVersion || data.arcDownload?.linked) return
      await checkDownload(ctx, data)
      const { response } = await askApplication(ctx.window, {
        type: 'warning',
        message: 'Move “' + basename(data.path) + '” to the Trash?',
        detail:
          'This moves the original file on your computer. Choose Hide from Arc to keep the file where it is.',
        buttons: ['Cancel', 'Move to Trash'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response !== 1 || ctx.window.isDestroyed()) return
      // A replacement may have appeared while the sheet was open.
      await checkDownload(ctx, data)
      await shell.trashItem(data.path)
      if (!ctx.window.isDestroyed() && ctx.library.download(id)?.path === data.path)
        await controlDownload(ctx, id, 'remove')
    }
  }
}
