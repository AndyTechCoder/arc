import { randomUUID } from 'node:crypto'
import { dialog } from 'electron'
import type { Requests } from '../shared/bridge'
import { packExtension } from './crx'
import type { WindowContext } from './windows'

type Source = { path: string; ticket: string }
const selected = new WeakMap<WindowContext, { root?: Source; key?: Source }>()

export async function packSource(ctx: WindowContext, { kind }: Requests['packSource'][0]) {
  if (ctx.options.mode !== 'browser' || (kind !== 'key' && kind !== 'root')) return null
  const { filePaths, canceled } = await dialog.showOpenDialog(
    ctx.window,
    kind === 'root'
      ? {
          title: 'Select extension root directory',
          properties: ['openDirectory'],
        }
      : {
          title: 'Select private key file',
          properties: ['openFile'],
          filters: [{ name: 'Private key', extensions: ['pem'] }],
        },
  )
  if (canceled || !filePaths.length || ctx.window.isDestroyed()) return null
  const ticket = randomUUID()
  const path = filePaths[0]
  selected.set(ctx, { ...selected.get(ctx), [kind]: { path, ticket } })
  return { label: path, ticket }
}

// The renderer may refer only to a file the user chose for this purpose in
// this window. In particular it never handles the private key material.
export async function savePackage(ctx: WindowContext, args: Requests['packExtension'][0]) {
  const files = selected.get(ctx)
  const root = files?.root
  const key = files?.key
  if (
    ctx.options.mode !== 'browser' ||
    !root ||
    args.root !== root.ticket ||
    (args.key && args.key !== key?.ticket)
  )
    throw Error('Select an extension folder and optional key.')
  const { filePath, canceled } = await dialog.showSaveDialog(ctx.window, {
    title: 'Pack extension',
    defaultPath: root.path + '.crx',
    filters: [{ name: 'Chrome extension', extensions: ['crx'] }],
  })
  if (canceled || !filePath || ctx.window.isDestroyed()) return null
  try {
    const result = await packExtension(root.path, filePath, args.key ? key?.path : undefined)
    selected.delete(ctx)
    return result
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('An output file already exists. Choose a new name.')
    throw Error('Could not pack this extension. Check the Manifest V3 folder, key and output location.')
  }
}
