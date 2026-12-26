import { contextBridge, ipcRenderer } from 'electron'

// Add a narrow set of methods alongside the installed extension host.
// Every call has a fixed operation and the ID of this extension document
// or worker. No bridge is installed on web pages or in content scripts.
type Listener = (...args: unknown[]) => void
type Signal = (receive: Listener) => () => void
function install(api: {
  editMenu: (op: string, id?: string | number, settings?: unknown) => Promise<void>
  detectLanguage: (id?: number) => Promise<string>
  highlight: (options: chrome.tabs.HighlightInfo) => Promise<unknown>
  searchHistory: (query: chrome.history.HistoryQuery) => Promise<chrome.history.HistoryItem[]>
  getVisits: (details: chrome.history.Url) => Promise<chrome.history.VisitItem[]>
  visited: Signal
  addUrl: (details: chrome.history.Url) => Promise<void>
  deleteUrl: (details: chrome.history.Url) => Promise<void>
  deleteRange: (range: chrome.history.Range) => Promise<void>
  deleteAll: () => Promise<void>
  visitRemoved: Signal
  downloadsDownload: (options: chrome.downloads.DownloadOptions) => Promise<number>
  downloadsSearch: (query: chrome.downloads.DownloadQuery) => Promise<chrome.downloads.DownloadItem[]>
  downloadsErase: (query: chrome.downloads.DownloadQuery) => Promise<number[]>
  downloadsPause: (id: number) => Promise<void>
  downloadsResume: (id: number) => Promise<void>
  downloadsCancel: (id: number) => Promise<void>
  panelGet: (options: unknown) => Promise<unknown>
  panelSet: (options: unknown) => Promise<void>
  panelBehavior: () => Promise<unknown>
  panelConfigure: (options: unknown) => Promise<void>
  panelLayout: () => Promise<unknown>
  panelOpen: (options: unknown) => Promise<void>
  panelClose: (options: unknown) => Promise<void>
  panelOpened: Signal
  panelClosed: Signal
  highlighted: Signal
  zoomChanged: Signal
  getZoom: (id?: number) => Promise<number>
  getZoomSettings: (id?: number) => Promise<chrome.tabs.ZoomSettings>
  setZoom: (id: number | undefined, factor: number) => Promise<void>
  duplicate: (id: number) => Promise<unknown>
  move: (ids: number | number[], options: chrome.tabs.MoveProperties) => Promise<unknown>
  moved: Signal
  attached: Signal
  detached: Signal
}) {
  const tabs = globalThis.chrome?.tabs
  if (!tabs) return
  // For callback-style calls Chrome exposes the error only for the
  // duration of that callback. Preserve Chromium's own descriptor (and
  // leave a sealed runtime alone). Promise callers get the rejection.
  function onError(error: unknown, callback: () => void) {
    const runtime = chrome.runtime
    const prior = Object.getOwnPropertyDescriptor(runtime, 'lastError')
    const reason = error instanceof Error ? error.message : String(error)
    const message = reason.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    if ((prior && !prior.configurable) || (!prior && !Object.isExtensible(runtime))) return callback()
    Object.defineProperty(runtime, 'lastError', { value: { message }, configurable: true })
    try {
      callback()
    } finally {
      if (prior) Object.defineProperty(runtime, 'lastError', prior)
      else Reflect.deleteProperty(runtime, 'lastError')
    }
  }
  const invoke = <T>(result: Promise<T>, callback?: (tab: T | undefined) => void) => {
    if (!callback) return result
    return void result.then(callback, (error) => onError(error, () => callback(undefined)))
  }
  function event(subscribe: Signal) {
    const listeners = new Set<Listener>()
    let stop: (() => void) | undefined
    return {
      addListener(listener: Listener) {
        if (typeof listener !== 'function') throw new TypeError('Expected a function.')
        listeners.add(listener)
        stop ??= subscribe((...args) => {
          for (const fn of [...listeners]) {
            try {
              fn(...args)
            } catch (error) {
              console.error(error)
            }
          }
        })
      },
      removeListener(listener: Listener) {
        listeners.delete(listener)
        if (!listeners.size) {
          stop?.()
          stop = undefined
        }
      },
      hasListener(listener: Listener) {
        return listeners.has(listener)
      },
      hasListeners() {
        return listeners.size > 0
      },
    }
  }
  function read<T>(request: (id?: number) => Promise<T>) {
    type Callback = (value: T | undefined) => void
    return (id?: number | Callback, callback?: Callback) =>
      typeof id === 'function' ? invoke(request(), id) : invoke(request(id), callback)
  }
  // The host provides the permission-scoped events. Replace only the
  // methods backed by the browser's real transfer list.
  function method<T, R>(fn: (value: T) => Promise<R>) {
    return (value: T, callback?: (result: R | undefined) => void) => invoke(fn(value), callback)
  }
  if (chrome.history && chrome.runtime.getManifest().permissions?.includes('history')) {
    Object.assign(chrome.history, {
      search: method(api.searchHistory),
      getVisits: method(api.getVisits),
      addUrl: method(api.addUrl),
      deleteUrl: method(api.deleteUrl),
      deleteRange: method(api.deleteRange),
      deleteAll: (callback?: () => void) => invoke(api.deleteAll(), callback),
      onVisited: event(api.visited),
      onVisitRemoved: event(api.visitRemoved),
    })
  }
  if (chrome.downloads && chrome.runtime.getManifest().permissions?.includes('downloads')) {
    Object.assign(chrome.downloads, {
      download: method(api.downloadsDownload),
      search: method(api.downloadsSearch),
      erase: method(api.downloadsErase),
      pause: method(api.downloadsPause),
      resume: method(api.downloadsResume),
      cancel: method(api.downloadsCancel),
    })
  }
  const manifest = chrome.runtime.getManifest()
  if (chrome.contextMenus && manifest.permissions?.includes('contextMenus')) {
    type Key = string | number
    type Handler = NonNullable<chrome.contextMenus.CreateProperties['onclick']>
    const handlers = new Map<Key, Handler>()
    const parents = new Map<Key, Key>()
    let next = 0
    let listening = false
    const remove = (id: Key) => {
      handlers.delete(id)
      parents.delete(id)
      for (const [child, parent] of parents) if (parent === id) remove(child)
    }
    function edit(op: 'create' | 'update', id: Key, settings: chrome.contextMenus.CreateProperties) {
      // Extension functions stay in the document or worker that supplied them.
      const { onclick, ...properties } = settings
      return api.editMenu(op, id, properties).then(() => {
        if (typeof onclick === 'function') {
          if (!listening) {
            chrome.contextMenus.onClicked.addListener((info, tab) => {
              if (tab) handlers.get(info.menuItemId)?.(info, tab)
            })
            listening = true
          }
          handlers.set(id, onclick)
        } else if (op === 'create' || onclick === null) handlers.delete(id)
        if (properties.parentId !== undefined) parents.set(id, properties.parentId)
        else if (op === 'create') parents.delete(id)
      })
    }
    Object.assign(chrome.contextMenus, {
      ACTION_MENU_TOP_LEVEL_LIMIT: 6,
      create(settings: chrome.contextMenus.CreateProperties, callback?: () => void) {
        const id = settings.id ?? ++next
        void edit('create', id, settings).then(callback, (error) => {
          if (callback) onError(error, callback)
          else console.warn(error)
        })
        return id
      },
      update(id: Key, settings: chrome.contextMenus.CreateProperties, callback?: () => void) {
        return invoke(edit('update', id, settings), callback)
      },
      remove(id: Key, callback?: () => void) {
        return invoke(
          api.editMenu('remove', id).then(() => remove(id)),
          callback,
        )
      },
      removeAll(callback?: () => void) {
        return invoke(
          api.editMenu('removeAll').then(() => {
            handlers.clear()
            parents.clear()
          }),
          callback,
        )
      },
    })
  }
  if (manifest.manifest_version === 3 && manifest.permissions?.includes('sidePanel')) {
    const sidePanel = {
      getLayout: (callback?: (value: unknown) => void) => invoke(api.panelLayout(), callback),
      getPanelBehavior: (callback?: (value: unknown) => void) => invoke(api.panelBehavior(), callback),
      setPanelBehavior: (options: unknown, callback?: () => void) =>
        invoke(api.panelConfigure(options), callback),
      setOptions: (options: unknown, callback?: () => void) => invoke(api.panelSet(options), callback),
      getOptions: (options: unknown, callback?: (value: unknown) => void) =>
        invoke(api.panelGet(options), callback),
      open: (options: unknown, callback?: () => void) => invoke(api.panelOpen(options), callback),
      close: (options: unknown, callback?: () => void) => invoke(api.panelClose(options), callback),
      onOpened: event(api.panelOpened),
      onClosed: event(api.panelClosed),
    }
    if (chrome.sidePanel) Object.assign(chrome.sidePanel, sidePanel)
    else if (Object.isExtensible(chrome)) Object.assign(chrome, { sidePanel })
  }
  Object.assign(tabs, {
    detectLanguage: read(api.detectLanguage),
    getZoom: read(api.getZoom),
    getZoomSettings: read(api.getZoomSettings),
    setZoom(id: number, factor?: number | (() => void), callback?: () => void) {
      return typeof factor === 'number'
        ? invoke(api.setZoom(id, factor), callback)
        : invoke(api.setZoom(undefined, id), factor)
    },
    highlight(options: chrome.tabs.HighlightInfo, callback?: (window: unknown) => void) {
      return invoke(api.highlight(options), callback)
    },
    onHighlighted: event(api.highlighted),
    onZoomChange: event(api.zoomChanged),
    onMoved: event(api.moved),
    onAttached: event(api.attached),
    onDetached: event(api.detached),
    move(
      ids: number | number[],
      options: chrome.tabs.MoveProperties,
      callback?: (tab: unknown) => void,
    ) {
      return invoke(api.move(ids, options), callback)
    },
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
  const signal =
    (name: string): Signal =>
    (receive) => {
      const send = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => receive(...args)
      ipcRenderer.on('crx-' + name, send)
      ipcRenderer.send('crx-add-listener', extensionId, name)
      return () => {
        ipcRenderer.removeListener('crx-' + name, send)
        ipcRenderer.send('crx-remove-listener', extensionId, name)
      }
    }
  const api = {
    editMenu: (op: string, id?: string | number, settings?: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'contextMenus.change', op, id, settings),
    detectLanguage: (id?: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.detectLanguage', id),
    highlight: (options: chrome.tabs.HighlightInfo) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.highlight', options),
    searchHistory: (query: chrome.history.HistoryQuery) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'history.search', query),
    getVisits: (details: chrome.history.Url) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'history.getVisits', details),
    addUrl: (details: chrome.history.Url) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'history.addUrl', details),
    deleteUrl: (details: chrome.history.Url) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'history.deleteUrl', details),
    deleteRange: (range: chrome.history.Range) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'history.deleteRange', range),
    deleteAll: () => ipcRenderer.invoke('crx-msg', extensionId, 'history.deleteAll'),
    visited: signal('history.onVisited'),
    visitRemoved: signal('history.onVisitRemoved'),
    downloadsDownload: (options: chrome.downloads.DownloadOptions) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.download', options),
    downloadsSearch: (query: chrome.downloads.DownloadQuery) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.search', query),
    downloadsErase: (query: chrome.downloads.DownloadQuery) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.erase', query),
    downloadsPause: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.pause', id),
    downloadsResume: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.resume', id),
    downloadsCancel: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.cancel', id),
    panelGet: (options: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.getOptions', options),
    panelSet: (options: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.setOptions', options),
    panelBehavior: () => ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.getPanelBehavior'),
    panelConfigure: (options: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.setPanelBehavior', options),
    panelLayout: () => ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.getLayout'),
    panelOpen: (options: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.open', options),
    panelClose: (options: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sidePanel.close', options),
    panelOpened: signal('sidePanel.onOpened'),
    panelClosed: signal('sidePanel.onClosed'),
    highlighted: signal('tabs.onHighlighted'),
    zoomChanged: signal('tabs.onZoomChange'),
    getZoom: (id?: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.getZoom', id),
    getZoomSettings: (id?: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.getZoomSettings', id),
    setZoom: (id: number | undefined, factor: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.setZoom', id, factor),
    moved: signal('tabs.onMoved'),
    attached: signal('tabs.onAttached'),
    detached: signal('tabs.onDetached'),
    move: (ids: number | number[], options: chrome.tabs.MoveProperties) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.move', ids, options),
    duplicate: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.duplicate', id),
  }
  if (process.contextIsolated) contextBridge.executeInMainWorld({ func: install, args: [api] })
  else install(api)
}
