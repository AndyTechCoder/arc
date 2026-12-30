import type { Extension, Session } from 'electron'
import type { WindowContext } from './windows'

type Input = (ctx: WindowContext, id: string) => void
const inputs = new WeakMap<Session, Set<Input>>()

// Only the browser's own toolbar, commands, menus and native extension
// window input can provide a gesture. A renderer cannot send one over IPC.
export function whenExtensionInvoked(ses: Session, observer: Input) {
  let set = inputs.get(ses)
  if (!set) inputs.set(ses, (set = new Set()))
  set.add(observer)
}

export function extensionInvoked(ses: Session, ctx: WindowContext, id: string) {
  inputs.get(ses)?.forEach((observer) => observer(ctx, id))
}

type Observer = (extension: Extension) => void
const subscriptions = new WeakMap<Session, { load: Set<Observer>; unload: Set<Observer> }>()

// All extension features of a Profile share the same two native listeners.
// Unloading can synchronously close a window and unsubscribe its observer.
// Take a snapshot so that dispatch has the same semantics as EventEmitter.
function events(ses: Session) {
  const prior = subscriptions.get(ses)
  if (prior) return prior
  const load = new Set<Observer>()
  const unload = new Set<Observer>()
  ses.extensions.on('extension-loaded', (_, extension) => {
    for (const notify of [...load]) notify(extension)
  })
  ses.extensions.on('extension-unloaded', (_, extension) => {
    for (const notify of [...unload]) notify(extension)
  })
  const pair = { load, unload }
  subscriptions.set(ses, pair)
  return pair
}

export function whenExtensionLoads(ses: Session, observer: Observer) {
  events(ses).load.add(observer)
}

export function whenExtensionUnloads(ses: Session, observer: Observer) {
  const { unload } = events(ses)
  unload.add(observer)
  return () => {
    unload.delete(observer)
  }
}
