import { join } from 'node:path'
import { existsSync } from 'node:fs'
import type { WindowContext } from './windows'
import type { Requests } from '../shared/bridge'

type WindowAddon = {
  hasSpaces: () => boolean
  typeIcon: (extension: string, folder: boolean) => Promise<Buffer | undefined> | undefined
  symbolImage: (name: string, points: number, weight: number) => Buffer | undefined
  menuEmoji: (glyph: string) => Buffer | undefined
  littlePanel: (view: Buffer) => boolean
  littleEntrance: (view: Buffer, x: number, y: number, scale: number) => boolean
  isScreenshot: (path: string) => boolean
  screenshotFolder: () => string | undefined
  copyFile: (path: string) => boolean
  imagePreview: (fd: number, side: number) => Promise<Buffer | undefined> | undefined
  begin: (view: Buffer) => boolean
  feedback: (pattern: number) => boolean
  sidebarArea: (
    view: Buffer,
    owner: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => boolean
  scrollPhases: (
    phase: (
      code: number,
      x?: number,
      y?: number,
      time?: number,
      amount?: number,
      owner?: number,
    ) => void,
  ) => boolean
  pictureWindow: (
    op: 0 | 1 | 2 | 3,
    id: number,
    ...args: (number | Buffer)[]
  ) => [number, number, number, number, number] | undefined
  desktopPicture: () => Promise<Buffer | undefined> | undefined
  copyCard: (bytes: Buffer, picture: boolean) => boolean
  composeImage: (image: Buffer) => boolean
  listen: (handler: (message: string) => void) => boolean
  reply: (token: number, result: string) => void
}

function openAddon(): WindowAddon | undefined {
  // Source-level tests run as native ESM without an Electron process.
  // Only the bundled main process has an adjacent application addon.
  if (process.platform !== 'darwin' || !process.versions.electron) return
  const path = join(__dirname, 'window.node')
  try {
    if (existsSync(path)) return require(path)
  } catch (error) {
    console.warn('Could not load AppKit integration', error)
  }
  return undefined
}
export const appKit = openAddon()

export function feedback(ctx: WindowContext, kind: Requests['feedback'][0]) {
  if (!appKit || !ctx.window.isFocused()) return
  if (kind === 'createSpace') {
    appKit.feedback(2)
    return
  }
  if (!ctx.store.data.settings.haptics) return
  if (kind === 'reorder') appKit.feedback(0)
  if (kind === 'snap') appKit.feedback(1)
}
