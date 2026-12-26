import { dialog } from 'electron'
import type { EaselInput } from '../shared/easelArchive'
import type { WindowContext } from './windows'
import { readEaselSource } from './easelSource'

export async function openEasels(ctx: WindowContext): Promise<EaselInput | null> {
  if (ctx.options.mode !== 'browser') return null
  const selection = await dialog.showOpenDialog(ctx.window, {
    title: 'Import Easels',
    buttonLabel: 'Import',
    message: 'Choose your exported collection or a single Easel.',
    filters: [{ name: 'Arc Easels', extensions: ['zip', 'json', 'html', 'htm'] }],
    // Electron supports mixed files and directories only on macOS.
    properties:
      process.platform === 'darwin' ? ['openFile', 'openDirectory', 'noResolveAliases'] : ['openFile'],
  })
  const path = selection.filePaths[0]
  if (selection.canceled || !path) return null
  return readEaselSource(path)
}
