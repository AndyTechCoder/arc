import { focusedHost } from '../desktopFrame'
import { app } from 'electron'
import { setTimeout as pause } from 'node:timers/promises'
import { webURL } from '../../shared/urls'
import { pageInSpace, tabById } from '../../shared/workspace'
import type { WindowOptions } from '../../shared/bridge'
import { appKit } from '../appKit'
import { liveDocuments } from '../guests'
import { windows, type WindowContext } from '../windows'
import { allowJavaScript } from './consent'
import { askWindow } from './requests'
import { catalog, windowSequence } from './catalog'
import {
  handleEvent,
  EventError,
  ancestor,
  descriptor,
  type Item,
  type EventBody,
  type Action,
} from './terms'

type Open = (options: WindowOptions) => WindowContext

function scriptWindows() {
  const available = [...windows.values()].filter(
    (ctx) => !ctx.window.isDestroyed() && ctx.options.mode !== 'settings',
  )
  const order = appKit?.windowOrder(available.map(({ window }) => window.getNativeWindowHandle()))
  return windowSequence(available, order)
}

function browserCatalog() {
  return catalog(
    app.getName(),
    app.getVersion(),
    !!focusedHost(),
    scriptWindows().map((ctx) => {
      const w = ctx.window
      return {
        id: String(w.id),
        mode: ctx.options.mode,
        state: ctx.state,
        data: ctx.store.data,
        fields: {
          pnam: w.getTitle(),
          hclb: w.isClosable(),
          ismn: w.isMinimizable(),
          pmnd: w.isMinimized(),
          prsz: w.isResizable(),
          pvis: w.isVisible(),
          iszm: w.isMaximizable(),
          pzum: w.isMaximized(),
        },
        pages: ctx.options.mode === 'incognito' ? new Map() : liveDocuments(ctx),
      }
    }),
  )
}
function context(entry: Item) {
  const id = ancestor(entry, 'WiND')?.id
  const ctx = [...windows.values()].find((c) => !c.window.isDestroyed() && String(c.window.id) === id)
  if (!ctx) throw new EventError('The window is no longer open.', -1728)
  return ctx
}
const invalid = (): never => {
  throw new EventError('Unsupported browser action.', -1708)
}
const address = (raw: unknown) => {
  const url = typeof raw === 'string' && raw.length <= 65536 && webURL(raw)
  if (!url) throw new EventError('Provide an HTTP or HTTPS address without credentials.', -1700)
  return url.href
}

function windowProperty(ctx: WindowContext, property: string | undefined, value: unknown) {
  const w = ctx.window
  if (property === 'pidx') {
    if (typeof value !== 'number' || !Number.isInteger(value))
      throw new EventError('Use a whole number for the window index.', -1700)
    const ordered = scriptWindows()
    const target = ordered[value - 1]
    if (!target) throw new EventError('That window index is out of range.', -1719)
    if (value === 1) {
      w.show()
      w.focus()
    } else if (target !== ctx) {
      // Identify the destination by window. The public list excludes
      // Settings, while AppKit's complete list can include it.
      if (
        !appKit?.moveWindow(w.getNativeWindowHandle(), target.window.getNativeWindowHandle()) ||
        scriptWindows()[value - 1] !== ctx
      )
        throw new EventError('This window could not be moved to that index.', -10000)
    }
    return
  }
  if (typeof value !== 'boolean') return invalid()
  switch (property) {
    case 'pmnd':
      if (value) w.minimize()
      else w.restore()
      break
    case 'pvis':
      if (value) w.show()
      else w.hide()
      break
    case 'pzum':
      if (value) w.maximize()
      else w.unmaximize()
      break
    default:
      return invalid()
  }
}
async function makeWindow(open: Open, options: WindowOptions) {
  const ctx = open(options)
  // Wait until the renderer has reported its initial selection and the
  // actual Little Arc page identifier, not the temporary startup state.
  for (let i = 0; i < 200 && !ctx.state.menu && !ctx.window.isDestroyed(); i++) await pause(30)
  const created = browserCatalog().children.WiND?.find((entry) => entry.id === String(ctx.window.id))
  if (!created || !ctx.state.menu) throw new EventError('The new window did not start.', -1712)
  return created
}

function tabZone(value: unknown) {
  switch (value) {
    case 'topApp':
      return 'favorites'
    case 'pinned':
      return 'pinned'
    case 'unpinned':
      return 'today'
    default:
      throw new EventError('Use topApp, pinned or unpinned for the tab location.', -1700)
  }
}

async function run(open: Open, entry: Item, { type, property, value, placement }: Action) {
  if (type === 'create') {
    if (value != null && !descriptor(value)) return invalid()
    const props = value ?? {}
    if (property === 'WiND' && entry.kind === 'capp') {
      if (props.mode !== undefined && !['normal', 'incognito'].includes(String(props.mode)))
        return invalid()
      if (props.inco !== undefined && typeof props.inco !== 'boolean') return invalid()
      return makeWindow(
        open,
        props.inco === true || props.mode === 'incognito'
          ? { mode: 'incognito' }
          : { mode: 'browser', command: 'newTab' },
      )
    }
    if (property !== 'tAbB') return invalid()
    const url = props['URL '] === undefined ? 'arc://newtab' : address(props['URL '])
    const zone = props.loca === undefined ? undefined : tabZone(props.loca)
    if (entry.kind === 'capp') {
      if (url === 'arc://newtab' || (zone && zone !== 'today')) return invalid()
      const little = await makeWindow(open, { mode: 'little', url })
      return little.fields.acTa
    }
    if (entry.kind !== 'sPaC' && entry.kind !== 'WiND' && entry.kind !== 'tAbB') return invalid()
    const ctx = context(entry)
    if (ctx.options.mode === 'incognito' || ctx.options.mode === 'little') return invalid()
    const spaceId = ancestor(entry, 'sPaC')?.id ?? ctx.state.spaceId
    const id = await askWindow(ctx, {
      type: 'create',
      url,
      spaceId,
      zone,
      placement:
        placement === 'before' || placement === 'after'
          ? { side: placement, anchor: entry.id }
          : placement && { edge: placement },
    })
    return (
      browserCatalog()
        .children.WiND?.find((w) => w.id === String(ctx.window.id))
        ?.children.tAbB?.find((t) => t.id === id) ?? invalid()
    )
  }
  const ctx = context(entry)
  const win = ctx.window
  if (
    type === 'close' &&
    (entry.kind === 'WiND' || (entry.kind === 'tAbB' && ctx.options.mode === 'little'))
  ) {
    win.close()
    return
  }
  if (type === 'set' && entry.kind === 'WiND') return windowProperty(ctx, property, value)
  if (ctx.options.mode === 'incognito') return invalid()
  const spaceId = ancestor(entry, 'sPaC')?.id ?? ctx.state.spaceId
  if (type === 'focus' && entry.kind === 'sPaC') {
    win.show()
    win.focus()
    await askWindow(ctx, { type, spaceId })
    return
  }
  if (entry.kind !== 'tAbB') return invalid()
  const tabId = entry.id
  if (type === 'execute') {
    if (!allowJavaScript())
      throw new EventError('JavaScript from Apple Events is disabled in View → Developer.', -1743)
    if (typeof value !== 'string' || value.length > 128 * 1024 || ctx.options.mode === 'little')
      return invalid()
    const tab = tabById(ctx.store.data, tabId)
    const space = ctx.store.data.spaces.find((s) => s.id === spaceId)
    const page = tab && space && pageInSpace(tab, space, ctx.state)
    const live = page && liveDocuments(ctx).get(page.id)
    if (
      !page ||
      !live?.active ||
      live.loading ||
      ctx.shieldPages ||
      !webURL(page.url) ||
      live.guest.mainFrame.url !== page.url
    )
      throw new EventError('Select a loaded website before running JavaScript.', -1728)
    // Never grant a synthetic user gesture. A navigation destroys this frame.
    const result = await live.guest.mainFrame.executeJavaScript(value, false)
    return typeof result === 'object' ? JSON.stringify(result) : String(result ?? '')
  }
  if (type === 'set') {
    if (property === 'loca') {
      if (ctx.options.mode === 'little') return invalid()
      await askWindow(ctx, { type: 'move', spaceId, tabId, zone: tabZone(value) })
      return
    }
    if (property !== 'URL ') return invalid()
    await askWindow(ctx, { type, spaceId, tabId, url: address(value) })
    return
  }
  if (type === 'focus') return invalid()
  if (type === 'select') {
    win.show()
    win.focus()
  }
  await askWindow(ctx, { type, spaceId, tabId })
  return
}

export function installAppleEvents(open: Open, testing: boolean) {
  const receive = async (event: EventBody) => {
    try {
      const value = await handleEvent(browserCatalog(), event, (target, action) =>
        run(open, target, action),
      )
      return { value }
    } catch (error) {
      if (error instanceof EventError) return { error: error.message, code: error.code }
      return { error: 'The browser could not complete this Apple Event.', code: -10000 }
    }
  }
  // Only the isolated desktop fixture can exercise the same dispatch on
  // platforms without Apple Events. No renderer receives this capability.
  if (testing)
    (app as NodeJS.EventEmitter).on(
      'test-apple-event',
      (event: EventBody, done: (r: unknown) => void) => {
        void receive(event).then(done)
      },
    )
  const binding = appKit
  if (!binding) return
  const installed = binding.listen((message) => {
    const event = JSON.parse(message) as EventBody
    void receive(event).then((result) => binding.reply(event.token, JSON.stringify(result)))
  })
  if (!installed) console.warn('Could not register browser Apple Events')
}
