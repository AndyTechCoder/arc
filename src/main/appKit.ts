import { join } from 'node:path'
import { existsSync } from 'node:fs'
import type { WindowContext } from './windows'
import type { Requests } from '../shared/bridge'

// The sidebar aligns to button centers. AppKit measures the inset to
// the edge of a 14 pt button on Tahoe and a 12 pt button on older systems.
export function browserLightPosition(library = false) {
  const radius = process.platform === 'darwin' && parseInt(process.getSystemVersion(), 10) >= 26 ? 7 : 6
  // Library aligns these controls with the 36 pt search field.
  return { x: (library ? 23 : 20) - radius, y: (library ? 28 : 24) - radius }
}

type WindowAddon = {
  pageFocus?: (view: Buffer, guestId: number, ...rectangles: number[]) => boolean
  browserMessage: {
    (
      view: Buffer,
      options: string,
      blocking: false,
    ): Promise<Electron.MessageBoxReturnValue | null> | undefined
    (view: Buffer | undefined, options: string, blocking: true): number | undefined
  }
  pasteURLHint: () => number | null | Promise<number | null>
  pasteURLCurrent: (change: number) => boolean
  sitePrompt: (
    view: Buffer,
    token: string,
    origin: string,
    message: string,
    initial: string,
    repeat: boolean,
    mode: 'prompt' | 'confirm' | 'alert',
    usePanel: boolean,
  ) => Promise<{ value: string | null; silence: boolean } | null> | undefined
  httpAuth: (
    view: Buffer,
    token: string,
    origin: string,
    retry: boolean,
    saved: boolean,
  ) => Promise<{ username: string; password: string } | 'saved' | null> | undefined
  dismissSitePrompt: (token: string) => void
  savePagePanel: (
    view: Buffer,
    path: string,
    index: number,
  ) => Promise<{ path: string; index: number } | null> | undefined
  windowButtons: (view: Buffer, visible: boolean, lightInk: boolean, library: boolean) => void
  editMenu: () => void
  writingToolsAvailable?: () => boolean
  hasSpaces: () => boolean
  arcRunning: () => boolean
  maxDisabledByPolicy: () => boolean
  fontFamilies?: () => string[]
  symbolImage: (name: string, points: number, weight: number, scale?: number) => Buffer | undefined
  menuEmoji: (glyph: string) => Buffer | undefined
  littlePanel: (view: Buffer) => boolean
  littleEntrance: (view: Buffer, x: number, y: number, scale: number, search: boolean) => boolean
  isScreenshot: (path: string) => boolean
  screenshotFolder: () => string | undefined
  fileReferencePath: (reference: string) => string | undefined
  copyFile: (path: string) => boolean
  downloadKind: (path: string) => string
  imagePreview: (fd: number, side: number) => Promise<Buffer | undefined> | undefined
  begin: (view: Buffer) => boolean
  feedback: (pattern: number) => boolean
  boostMaterial: (view: Buffer, scale: number, opacity: number, dark: boolean) => boolean
  themeMaterial: (view: Buffer, scale: number, pivot: number, flip: boolean, dark: boolean) => boolean
  sidebarArea: (
    view: Buffer,
    owner: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => boolean
  monitorEdge?: {
    (owner: number, view: Buffer, width: number, move: (x: number, y: number) => void): boolean
    (owner: number): boolean
  }
  legacyScrollers: () => boolean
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
  watchDocument: (view: Buffer, id: number, headerHeight: number) => boolean
  holdingDocument: (id: number) => boolean
  pictureWindow: (
    op: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7,
    id: number,
    ...args: (number | Buffer)[]
  ) => [number, number, number, number, number] | undefined
  desktopPicture: () => Promise<Buffer | undefined> | undefined
  copyCard: (bytes: Buffer, picture: boolean) => boolean
  copyPortrait: (image: Buffer) => boolean
  openAppleMail?: (link: string) => Promise<boolean> | undefined
  composeImage: (image: Buffer, airDrop?: boolean) => boolean
  windowOrder: (views: Buffer[]) => number[]
  moveWindow: (view: Buffer, target: Buffer) => boolean
  listen: (handler: (message: string) => void) => boolean
  reply: (token: number, result: string) => void
}

function openAddon(): WindowAddon | undefined {
  // ELECTRON_RUN_AS_NODE also exposes process.versions.electron.
  // Only the bundled browser process owns AppKit and its adjacent addon.
  if (process.platform !== 'darwin' || process.type !== 'browser' || typeof __dirname !== 'string')
    return
  const path = join(__dirname, 'window.node')
  try {
    if (existsSync(path)) return require(path)
  } catch (error) {
    console.warn('Could not load AppKit integration', error)
  }
  return undefined
}
export const appKit = openAddon()

const themeTicks = new WeakMap<WindowContext, number>()

export function themeTick(ctx: WindowContext) {
  // A fast turn can pass multiple marks in one frame. Coalesce them
  // and keep this independent of the tab reordering preference.
  const now = performance.now()
  if (appKit && now - (themeTicks.get(ctx) ?? -Infinity) >= 44) {
    themeTicks.set(ctx, now)
    appKit.feedback(0)
  }
}

export function feedback(ctx: WindowContext, kind: Requests['feedback'][0]) {
  if (!appKit || !ctx.window.isFocused()) return
  if (kind === 'createSpace') {
    appKit.feedback(2)
    return
  }
  if (kind === 'theme') return themeTick(ctx)
  if (!ctx.store.data.settings.haptics) return
  if (kind === 'reorder') appKit.feedback(0)
  if (kind === 'snap') appKit.feedback(1)
}
