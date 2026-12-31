import { dialog } from 'electron'
import type { EaselInput } from '../shared/easelArchive'
import type { WindowContext } from './windows'
import { readEaselSource } from './easelSource'

export async function openEasels(ctx: WindowContext): Promise<EaselInput | null> {
  if (ctx.options.mode !== 'browser') return null
  const selection = await dialog.showOpenDialog(ctx.window, {
    title: 'Import Easels',
    buttonLabel: 'Import',
    message:
      'Choose a collection or individual Easels. PNG and JPEG files open as a single picture on each board.',
    filters: [{ name: 'Arc Easels', extensions: ['zip', 'json', 'html', 'htm', 'png', 'jpg', 'jpeg'] }],
    // Electron supports mixed files and directories only on macOS.
    properties:
      process.platform === 'darwin'
        ? ['openFile', 'openDirectory', 'noResolveAliases', 'multiSelections']
        : ['openFile', 'multiSelections'],
  })
  if (selection.canceled || !selection.filePaths.length) return null
  return readEaselSource(selection.filePaths)
}
