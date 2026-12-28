// An extension registers filters for individual listeners, even in a single
// worker. Keep the matching local to that extension. The main process checks
// the permission and the Profile before it ever sends a navigation.
import { navigationFilter } from '../shared/extensionUrl'
export { navigationFilter }

type Test = (url: URL) => boolean
type Listener = (...args: unknown[]) => void
type Signal = (receive: Listener) => () => void

function navigationEvent(subscribe: Signal) {
  const listeners = new Map<Listener, Test>()
  let stop: (() => void) | undefined
  function deliver(detail: unknown) {
    if (!detail || typeof detail !== 'object' || !('url' in detail) || typeof detail.url !== 'string')
      return
    const url = URL.parse(detail.url)
    if (!url) return
    url.hash = ''
    for (const [receive, matches] of [...listeners]) {
      try {
        if (matches(url)) receive(detail)
      } catch (error) {
        console.error(error)
      }
    }
  }
  return (listener: Listener, filters?: unknown) => {
    const filter = navigationFilter(filters)
    listeners.set(listener, filter)
    stop ??= subscribe(deliver)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        stop?.()
        stop = undefined
      }
    }
  }
}

export function navigationSignals(signal: (name: string) => Signal) {
  const names = [
    'onBeforeNavigate',
    'onCommitted',
    'onDOMContentLoaded',
    'onCompleted',
    'onErrorOccurred',
    'onCreatedNavigationTarget',
    'onHistoryStateUpdated',
    'onReferenceFragmentUpdated',
  ]
  return Object.fromEntries(
    names.map((name) => [name, navigationEvent(signal('webNavigation.' + name))] as const),
  )
}
