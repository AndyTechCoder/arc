import { contextBridge, ipcRenderer } from 'electron'

// Add a narrow set of methods alongside the installed extension host.
// Every call has a fixed operation and the ID of this extension document
// or worker. No bridge is installed on web pages or in content scripts.
function install(api: { duplicate: (id: number) => Promise<unknown> }) {
  const tabs = globalThis.chrome?.tabs
  if (!tabs) return
  const invoke = <T>(result: Promise<T>, callback?: (tab: T | undefined) => void) => {
    if (!callback) return result
    return void result.then(callback, () => callback(undefined))
  }
  Object.assign(tabs, {
    duplicate(id: number, callback?: (tab: unknown) => void) {
      return invoke(api.duplicate(id), callback)
    },
  })
}

// A worker's isolated preload doesn't have a Location object. Check its
// own execution context before making the methods available.
function identity() {
  const url = globalThis.location
  if (url?.protocol !== 'chrome-extension:') return
  const id = globalThis.chrome?.runtime?.id
  return id === url.hostname ? id : undefined
}
const extensionId: string | undefined =
  typeof location !== 'undefined'
    ? location.protocol === 'chrome-extension:'
      ? location.hostname
      : undefined
    : process.contextIsolated
      ? contextBridge.executeInMainWorld({ func: identity })
      : identity()

if (extensionId && /^[a-p]{32}$/.test(extensionId)) {
  const api = {
    duplicate: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.duplicate', id),
  }
  if (process.contextIsolated) contextBridge.executeInMainWorld({ func: install, args: [api] })
  else install(api)
}
