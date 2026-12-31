import { contextBridge, ipcRenderer } from 'electron'
import { extensionConstants } from './extensionConstants'
import type { LoadEvents } from '../shared/extensionLifecycle'
import { contentTypes } from '../shared/extensionContent'
import type { navigationSignals } from './extensionNavigation'

// Add a narrow set of methods alongside the installed extension host.
// Every call has a fixed operation and the ID of this extension document
// or worker. No bridge is installed on web pages or in content scripts.
type Listener = (...args: unknown[]) => void
type Signal = (receive: Listener) => () => void
function install(api: {
  frame: (details: unknown) => Promise<unknown>
  navigation: ReturnType<typeof navigationSignals>
  acceptLanguages: () => Promise<string[] | undefined>
  notifications: Record<string, (...args: unknown[]) => Promise<unknown>>
  notificationEvents: Record<string, Signal>
  speech: (op: string, token?: string, text?: string, options?: unknown) => Promise<unknown>
  speechEvent: Signal
  voicesChanged: Signal
  inactive: () => Promise<chrome.management.ExtensionInfo[]>
  installed: Signal
  uninstalled: Signal
  networkRules: (op: string, input?: unknown) => Promise<unknown>
  lifecycle?: (listen: (version: string, events: LoadEvents) => void) => void
  button: (op: string, tab?: number, value?: unknown) => Promise<unknown>
  pageRules: (op: string, value: unknown) => Promise<unknown>
  buttonIcon: (details: unknown) => Promise<void>
  buttonPopup: (options?: chrome.action.OpenPopupOptions) => Promise<void>
  buttonChanged: Signal
  editMenu: (op: string, id?: string | number, settings?: unknown) => Promise<void>
  captureVisibleTab: (id?: number, options?: chrome.tabs.CaptureVisibleTabOptions) => Promise<string>
  saveAsMHTML: (details: chrome.pageCapture.SaveDetails) => Promise<string>
  detectLanguage: (id?: number) => Promise<string>
  getTab: (id: number) => Promise<chrome.tabs.Tab>
  removeTabs: (ids: number | number[]) => Promise<void>
  goBack: (id?: number) => Promise<void>
  goForward: (id?: number) => Promise<void>
  reload: (id?: number, options?: chrome.tabs.ReloadProperties) => Promise<void>
  highlight: (options: chrome.tabs.HighlightInfo) => Promise<unknown>
  windows: {
    remove: (id: number) => Promise<void>
    get: (id: number, options?: chrome.windows.QueryOptions) => Promise<chrome.windows.Window>
    current: (options?: chrome.windows.QueryOptions) => Promise<chrome.windows.Window>
    last: (options?: chrome.windows.QueryOptions) => Promise<chrome.windows.Window>
    all: (options?: chrome.windows.QueryOptions) => Promise<chrome.windows.Window[]>
    create: (options?: chrome.windows.CreateData) => Promise<chrome.windows.Window>
    update: (id: number, options: chrome.windows.UpdateInfo) => Promise<chrome.windows.Window>
  }
  searchQuery: (query: chrome.search.QueryInfo) => Promise<void>
  keyword: {
    start: Signal
    change: Signal
    enter: Signal
    cancel: Signal
    delete: Signal
    set: (value: unknown) => Promise<void>
    suggest: (token: string, values: unknown[]) => Promise<void>
  }
  privacy: {
    get: (name: string, details: unknown) => Promise<unknown>
    set: (name: string, details: unknown) => Promise<void>
    clear: (name: string, details: unknown) => Promise<void>
    changes: Record<string, Signal>
  }
  fonts: {
    get: (name: string, details?: unknown) => Promise<unknown>
    set: (name: string, details: unknown) => Promise<void>
    clear: (name: string, details?: unknown) => Promise<void>
    list: () => Promise<unknown>
    changes: Record<string, Signal>
  }
  sites: {
    categories: string[]
    get: (type: string, value: unknown) => Promise<unknown>
    set: (type: string, value: unknown) => Promise<void>
    clear: (type: string, value: unknown) => Promise<void>
    resources: (type: string) => Promise<unknown>
  }
  readingList: {
    query: (options: unknown) => Promise<unknown>
    addEntry: (options: unknown) => Promise<void>
    updateEntry: (options: unknown) => Promise<void>
    removeEntry: (options: unknown) => Promise<void>
    onEntryAdded: Signal
    onEntryUpdated: Signal
    onEntryRemoved: Signal
  }
  bookmarks: {
    get: (ids: unknown) => Promise<unknown>
    getTree: () => Promise<unknown>
    getSubTree: (id: unknown) => Promise<unknown>
    getRecent: (count: unknown) => Promise<unknown>
    getChildren: (id: unknown) => Promise<unknown>
    search: (query: unknown) => Promise<unknown>
    create: (entry: unknown) => Promise<unknown>
    update: (id: string, details: unknown) => Promise<unknown>
    move: (id: string, details: unknown) => Promise<unknown>
    remove: (id: string) => Promise<void>
    removeTree: (id: string) => Promise<void>
    onCreated: Signal
    onChanged: Signal
    onRemoved: Signal
    onMoved: Signal
    onChildrenReordered: Signal
    onImportBegan: Signal
    onImportEnded: Signal
  }
  recent: (filter?: chrome.sessions.Filter) => Promise<chrome.sessions.Session[]>
  devices: (filter?: chrome.sessions.Filter) => Promise<chrome.sessions.Device[]>
  reopen: (id?: string) => Promise<chrome.sessions.Session>
  recentChanged: Signal
  topSites: () => Promise<chrome.topSites.MostVisitedURL[]>
  browsingSettings: () => Promise<chrome.browsingData.SettingsResult>
  browsingRemove: (
    options: chrome.browsingData.RemovalOptions,
    types: chrome.browsingData.DataTypeSet,
  ) => Promise<void>
  searchHistory: (query: chrome.history.HistoryQuery) => Promise<chrome.history.HistoryItem[]>
  getVisits: (details: chrome.history.Url) => Promise<chrome.history.VisitItem[]>
  visited: Signal
  addUrl: (details: chrome.history.Url) => Promise<void>
  deleteUrl: (details: chrome.history.Url) => Promise<void>
  deleteRange: (range: chrome.history.Range) => Promise<void>
  deleteAll: () => Promise<void>
  visitRemoved: Signal
  downloadsDetermine: Signal
  downloadsSuggest: (key: string, value: unknown) => Promise<void>
  downloadsDownload: (options: chrome.downloads.DownloadOptions) => Promise<number>
  downloadsSearch: (query: chrome.downloads.DownloadQuery) => Promise<chrome.downloads.DownloadItem[]>
  downloadsErase: (query: chrome.downloads.DownloadQuery) => Promise<number[]>
  downloadsGetFileIcon: (id: number, options?: chrome.downloads.GetFileIconOptions) => Promise<string>
  downloadsPause: (id: number) => Promise<void>
  downloadsResume: (id: number) => Promise<void>
  downloadsCancel: (id: number) => Promise<void>
  downloadsOpen: (id: number) => Promise<void>
  downloadsRemoveFile: (id: number) => Promise<void>
  downloadsAcceptDanger: (id: number) => Promise<void>
  downloadsSetUiOptions: (enabled: boolean) => Promise<void>
  downloadsSetShelfEnabled: (enabled: boolean) => Promise<void>
  downloadsShow: (id: number) => Promise<void>
  downloadsShowFolder: () => Promise<void>
  panelGet: (options: unknown) => Promise<unknown>
  panelSet: (options: unknown) => Promise<void>
  panelBehavior: () => Promise<unknown>
  panelConfigure: (options: unknown) => Promise<void>
  panelLayout: () => Promise<unknown>
  panelOpen: (options: unknown) => Promise<void>
  panelClose: (options: unknown) => Promise<void>
  panelOpened: Signal
  panelClosed: Signal
  groups: {
    group: (options: unknown) => Promise<number>
    ungroup: (ids: unknown) => Promise<void>
    get: (id: number) => Promise<unknown>
    query: (options: unknown) => Promise<unknown>
    update: (id: number, options: unknown) => Promise<unknown>
    move: (id: number, options: unknown) => Promise<unknown>
    created: Signal
    removed: Signal
    moved: Signal
    updated: Signal
  }
  highlighted: Signal
  zoomChanged: Signal
  getZoom: (id?: number) => Promise<number>
  getZoomSettings: (id?: number) => Promise<chrome.tabs.ZoomSettings>
  setZoomSettings: (id: number | undefined, settings: chrome.tabs.ZoomSettings) => Promise<void>
  setZoom: (id: number | undefined, factor: number) => Promise<void>
  createTab: (options?: chrome.tabs.CreateProperties) => Promise<unknown>
  updateTab: (id: number | undefined, options: chrome.tabs.UpdateProperties) => Promise<unknown>
  createSplit: (ids: number[]) => Promise<number>
  unsplit: (id: number) => Promise<void>
  discard: (id?: number) => Promise<unknown>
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
  function errorMessage(error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    return reason.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  }
  function onError(error: unknown, callback: () => void) {
    const runtime = chrome.runtime
    const prior = Object.getOwnPropertyDescriptor(runtime, 'lastError')
    const message = errorMessage(error)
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
    // Failure has no positional result, including for methods that
    // normally return one item. Keep the IPC transport out of the error.
    if (!callback)
      return result.catch((error) => {
        throw Error(errorMessage(error))
      })
    return void result.then(callback, (error) =>
      onError(error, () => Reflect.apply(callback, undefined, [])),
    )
  }
  if (chrome.i18n && Object.getOwnPropertyDescriptor(chrome.i18n, 'getAcceptLanguages')?.writable) {
    const fallback = chrome.i18n.getAcceptLanguages.bind(chrome.i18n)
    const preferred = async () => (await api.acceptLanguages()) ?? fallback()
    Object.assign(chrome.i18n, {
      getAcceptLanguages: (callback?: Listener) => invoke(preferred(), callback),
    })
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
  if (
    api.lifecycle &&
    ['onStartup', 'onInstalled'].every(
      (name) => Object.getOwnPropertyDescriptor(chrome.runtime, name)?.writable,
    )
  ) {
    // Native events can arrive on some load paths. Keep them, and deliver
    // either source to the worker's listeners only once for this activation.
    const runtime = chrome.runtime
    const version = runtime.getManifest().version
    function once(native: {
      addListener: (fn: Listener) => void
      removeListener: (fn: Listener) => void
    }) {
      let deliver: Listener | undefined
      let delivered = false
      const emit = (...args: unknown[]) => {
        if (delivered || !deliver) return
        delivered = true
        deliver(...args)
      }
      const signal = event((receive) => {
        deliver = receive
        native.addListener(emit)
        return () => {
          native.removeListener(emit)
          deliver = undefined
        }
      })
      return { signal, emit }
    }
    const installed = once(runtime.onInstalled)
    const startup = once(runtime.onStartup)
    Object.assign(runtime, { onInstalled: installed.signal, onStartup: startup.signal })
    api.lifecycle((expected, events) => {
      if (version !== expected) return
      if (events.installed) installed.emit(events.installed)
      if (events.startup) startup.emit()
    })
  }
  const management = chrome.management
  if (
    management &&
    typeof management.getAll === 'function' &&
    typeof management.get === 'function' &&
    chrome.runtime.getManifest().permissions?.includes('management')
  ) {
    type Info = chrome.management.ExtensionInfo
    const one = management.get.bind(management)
    const all = management.getAll.bind(management)
    // Keep Chromium's results, including the extension's own record.
    // Ask the browser only for entries Chromium could not see.
    const lookup = (id: string) =>
      one(id).catch(async (err: unknown) => {
        if (/^[a-p]{32}$/.test(id)) {
          const disabled = (await api.inactive()).find((item) => item.id === id)
          if (disabled) return disabled
        }
        throw err
      })
    Object.assign(management, {
      get: (id: string, callback?: (row?: Info) => void) => invoke(lookup(id), callback),
      getAll: (callback?: (rows?: Info[]) => void) =>
        invoke(
          all().then(async (current) => {
            const active = new Set(current.map((item) => item.id))
            return current.concat((await api.inactive()).filter((item) => !active.has(item.id)))
          }),
          callback,
        ),
      onInstalled: event((receive) =>
        api.installed((id) => {
          if (typeof id === 'string')
            void lookup(id).then(
              (row) => receive(row),
              () => {},
            )
        }),
      ),
      onUninstalled: event(api.uninstalled),
    })
  }
  // Back, Forward, Reload and Remove supply zero callback arguments.
  function complete(result: Promise<void>, callback?: () => void) {
    return invoke(result, callback && (() => callback()))
  }
  function historyStep(request: (id?: number) => Promise<void>) {
    return (id?: number | (() => void), callback?: () => void) =>
      typeof id === 'function' ? complete(request(), id) : complete(request(id), callback)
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
  // The host catches errors and resolves undefined even when a window
  // request failed. Preserve both the promise and callback contracts.
  function optional<T extends object, R>(request: (options?: T) => Promise<R>) {
    type Callback = (value: R | undefined) => void
    return (options?: T | Callback, callback?: Callback) =>
      typeof options === 'function'
        ? invoke(request(), options as Callback)
        : invoke(request(options), callback)
  }
  if (chrome.windows)
    Object.assign(chrome.windows, {
      get(
        id: number,
        options?: chrome.windows.QueryOptions | ((win?: chrome.windows.Window) => void),
        callback?: (win?: chrome.windows.Window) => void,
      ) {
        return optional((value?: chrome.windows.QueryOptions) => api.windows.get(id, value))(
          options,
          callback,
        )
      },
      remove(id: number, callback?: () => void) {
        if (callback != null && typeof callback !== 'function') throw TypeError('Expected a callback.')
        return complete(api.windows.remove(id), callback)
      },
      getCurrent: optional(api.windows.current),
      getLastFocused: optional(api.windows.last),
      getAll: optional(api.windows.all),
      create: optional(api.windows.create),
      update(
        id: number,
        options: chrome.windows.UpdateInfo,
        callback?: (win?: chrome.windows.Window) => void,
      ) {
        return invoke(api.windows.update(id, options), callback)
      },
    })
  if (
    chrome.webNavigation &&
    (chrome.runtime.getManifest().permissions?.includes('webNavigation') ||
      chrome.runtime.getManifest().optional_permissions?.includes('webNavigation'))
  ) {
    Object.assign(chrome.webNavigation, {
      getFrame(details: unknown, callback?: (result: unknown) => void) {
        return invoke(api.frame(details), callback)
      },
    })
    for (const [name, subscribe] of Object.entries(api.navigation)) {
      const listeners = new Map<Listener, () => void>()
      Object.assign(chrome.webNavigation, {
        [name]: {
          addListener(listener: Listener, filters?: unknown) {
            if (typeof listener !== 'function') throw new TypeError('Expected a function.')
            if (!listeners.has(listener)) listeners.set(listener, subscribe(listener, filters))
          },
          removeListener(listener: Listener) {
            const remove = listeners.get(listener)
            if (remove) {
              listeners.delete(listener)
              remove()
            }
          },
          hasListener(listener: Listener) {
            return listeners.has(listener)
          },
          hasListeners() {
            return listeners.size > 0
          },
        },
      })
    }
  }
  if (chrome.omnibox && chrome.runtime.getManifest().omnibox?.keyword) {
    const keyword = api.keyword
    Object.assign(chrome.omnibox, {
      OnInputEnteredDisposition: {
        CURRENT_TAB: 'currentTab',
        NEW_FOREGROUND_TAB: 'newForegroundTab',
        NEW_BACKGROUND_TAB: 'newBackgroundTab',
      },
      setDefaultSuggestion: method(keyword.set),
      onInputStarted: event(keyword.start),
      onInputCancelled: event(keyword.cancel),
      onInputEntered: event(keyword.enter),
      onDeleteSuggestion: event(keyword.delete),
      onInputChanged: event((receive) =>
        keyword.change((text, ticket) => {
          if (typeof ticket !== 'string') return
          let sent = false
          receive(text, (suggestions: unknown[]) => {
            if (sent || !Array.isArray(suggestions)) return
            sent = true
            void keyword.suggest(ticket, suggestions.slice(0, 32)).catch(() => {})
          })
        }),
      ),
    })
  }
  if (
    chrome.privacy &&
    (chrome.runtime.getManifest().permissions?.includes('privacy') ||
      chrome.runtime.getManifest().optional_permissions?.includes('privacy'))
  ) {
    const privacy = api.privacy
    for (const [section, name] of [
      ['network', 'networkPredictionEnabled'],
      ['network', 'webRTCIPHandlingPolicy'],
      ['services', 'searchSuggestEnabled'],
      ['services', 'translationServiceEnabled'],
      ['services', 'autofillSettings'],
      ['services', 'autofillEnabled'],
      ['services', 'autofillAddressEnabled'],
      ['services', 'autofillCreditCardEnabled'],
      ['websites', 'hyperlinkAuditingEnabled'],
      ['websites', 'referrersEnabled'],
      ['websites', 'doNotTrackEnabled'],
    ] as const) {
      const target = chrome.privacy[section]
      if (!target) continue
      // Electron can expose a native ChromeSetting whose methods never
      // settle. Replace only the fields backed by this Profile.
      Object.assign(target, {
        [name]: {
          get: (details: unknown, callback?: (value: unknown) => void) =>
            invoke(privacy.get(name, details), callback),
          set: (details: unknown, callback?: () => void) =>
            invoke(privacy.set(name, details), callback ? () => callback() : undefined),
          clear: (details: unknown, callback?: () => void) =>
            invoke(privacy.clear(name, details), callback ? () => callback() : undefined),
          onChange: event(privacy.changes[name]),
        },
      })
    }
  }
  if (
    chrome.fontSettings &&
    (chrome.runtime.getManifest().permissions?.includes('fontSettings') ||
      chrome.runtime.getManifest().optional_permissions?.includes('fontSettings'))
  ) {
    const fonts = api.fonts
    Object.assign(chrome.fontSettings, {
      GenericFamily: {
        STANDARD: 'standard',
        SANSSERIF: 'sansserif',
        SERIF: 'serif',
        FIXED: 'fixed',
        CURSIVE: 'cursive',
        FANTASY: 'fantasy',
        MATH: 'math',
      },
      ScriptCode: { ZYYY: 'Zyyy' },
      LevelOfControl: {
        NOT_CONTROLLABLE: 'not_controllable',
        CONTROLLED_BY_OTHER_EXTENSIONS: 'controlled_by_other_extensions',
        CONTROLLABLE_BY_THIS_EXTENSION: 'controllable_by_this_extension',
        CONTROLLED_BY_THIS_EXTENSION: 'controlled_by_this_extension',
      },
      getFontList: (callback?: (result: unknown) => void) => invoke(fonts.list(), callback),
    })
    for (const name of ['Font', 'DefaultFontSize', 'DefaultFixedFontSize', 'MinimumFontSize']) {
      type Result = (value: unknown) => void
      Object.assign(chrome.fontSettings, {
        ['get' + name]: (details?: unknown, callback?: Result) =>
          typeof details === 'function'
            ? invoke(fonts.get(name), details as Result)
            : invoke(fonts.get(name, details), callback),
        ['set' + name]: (details: unknown, callback?: () => void) =>
          invoke(fonts.set(name, details), callback ? () => callback() : undefined),
        ['clear' + name]: (details?: unknown, callback?: () => void) => {
          const done = typeof details === 'function' ? details : callback
          return invoke(
            fonts.clear(name, typeof details === 'function' ? undefined : details),
            done ? () => done() : undefined,
          )
        },
        ['on' + name + 'Changed']: event(fonts.changes[name]),
      })
    }
  }
  if (
    chrome.contentSettings &&
    (chrome.runtime.getManifest().permissions?.includes('contentSettings') ||
      chrome.runtime.getManifest().optional_permissions?.includes('contentSettings'))
  ) {
    const sites = api.sites
    Object.assign(chrome.contentSettings, {
      Scope: { REGULAR: 'regular', INCOGNITO_SESSION_ONLY: 'incognito_session_only' },
    })
    for (const type of sites.categories) {
      const prefix =
        type === 'automaticDownloads'
          ? 'MultipleAutomaticDownloads'
          : type[0].toUpperCase() + type.slice(1)
      const ask = !['images', 'javascript', 'popups', 'sound'].includes(type)
      const write = (op: typeof sites.set) => (details: unknown, callback?: () => void) =>
        invoke(op(type, details), callback ? () => callback() : undefined)
      Object.assign(chrome.contentSettings, {
        [type]: {
          get: method((details: unknown) => sites.get(type, details)),
          set: write(sites.set),
          clear: write(sites.clear),
          getResourceIdentifiers: (callback?: (ids: unknown) => void) =>
            invoke(sites.resources(type), callback),
        },
        [prefix + 'ContentSetting']: { ALLOW: 'allow', BLOCK: 'block', ...(ask ? { ASK: 'ask' } : {}) },
      })
    }
  }
  const articles = Reflect.get(chrome, 'readingList')
  if (
    articles &&
    ((chrome.runtime.getManifest().permissions as readonly string[] | undefined)?.includes(
      'readingList',
    ) ||
      (chrome.runtime.getManifest().optional_permissions as readonly string[] | undefined)?.includes(
        'readingList',
      ))
  ) {
    const list = api.readingList
    const edit = (change: typeof list.addEntry) => (entry: unknown, callback?: () => void) =>
      invoke(change(entry), callback ? () => callback() : undefined)
    Object.assign(articles, {
      query: method(list.query),
      addEntry: edit(list.addEntry),
      updateEntry: edit(list.updateEntry),
      removeEntry: edit(list.removeEntry),
      onEntryAdded: event(list.onEntryAdded),
      onEntryUpdated: event(list.onEntryUpdated),
      onEntryRemoved: event(list.onEntryRemoved),
    })
  }
  if (
    chrome.bookmarks &&
    (chrome.runtime.getManifest().permissions?.includes('bookmarks') ||
      chrome.runtime.getManifest().optional_permissions?.includes('bookmarks'))
  ) {
    const bookmark = api.bookmarks
    type Callback = (result: unknown) => void
    const edit =
      (change: typeof bookmark.update) => (id: string, details: unknown, callback?: Callback) =>
        invoke(change(id, details), callback)
    const remove = (op: typeof bookmark.remove) => (id: string, callback?: () => void) =>
      invoke(op(id), callback ? () => callback() : undefined)
    Object.assign(chrome.bookmarks, {
      get: method(bookmark.get),
      getTree: (callback?: Callback) => invoke(bookmark.getTree(), callback),
      getChildren: method(bookmark.getChildren),
      getSubTree: method(bookmark.getSubTree),
      getRecent: method(bookmark.getRecent),
      search: method(bookmark.search),
      create: method(bookmark.create),
      update: edit(bookmark.update),
      move: edit(bookmark.move),
      remove: remove(bookmark.remove),
      removeTree: remove(bookmark.removeTree),
      onCreated: event(bookmark.onCreated),
      onChanged: event(bookmark.onChanged),
      onRemoved: event(bookmark.onRemoved),
      onMoved: event(bookmark.onMoved),
      onChildrenReordered: event(bookmark.onChildrenReordered),
      onImportBegan: event(bookmark.onImportBegan),
      onImportEnded: event(bookmark.onImportEnded),
    })
  }
  if (
    chrome.topSites &&
    (chrome.runtime.getManifest().permissions?.includes('topSites') ||
      chrome.runtime.getManifest().optional_permissions?.includes('topSites'))
  ) {
    Object.assign(chrome.topSites, {
      get: (callback?: (sites?: chrome.topSites.MostVisitedURL[]) => void) =>
        invoke(api.topSites(), callback),
    })
  }
  if (
    chrome.sessions &&
    (chrome.runtime.getManifest().permissions?.includes('sessions') ||
      chrome.runtime.getManifest().optional_permissions?.includes('sessions'))
  ) {
    function optional<T, R>(fn: (value?: T) => Promise<R>) {
      type Callback = (result?: R) => void
      return (value?: T | Callback, callback?: Callback) =>
        typeof value === 'function' ? invoke(fn(), value as Callback) : invoke(fn(value), callback)
    }
    Object.assign(chrome.sessions, {
      MAX_SESSION_RESULTS: 25,
      getRecentlyClosed: optional(api.recent),
      getDevices: optional(api.devices),
      restore: optional(api.reopen),
      onChanged: event(api.recentChanged),
    })
  }
  if (
    chrome.history &&
    (chrome.runtime.getManifest().permissions?.includes('history') ||
      chrome.runtime.getManifest().optional_permissions?.includes('history'))
  ) {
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
  const manifest = chrome.runtime.getManifest()
  function installPermissionAPI(key: 'search' | 'browsingData' | 'pageCapture', methods: object) {
    if (chrome[key]) Object.assign(chrome[key], methods)
    else if (manifest.optional_permissions?.includes(key)) {
      // Chrome hides the optional namespace while the permission is off.
      // Saved methods still go through the main process on every call.
      let allowed = false
      let changed = false
      const update =
        (grant: boolean) =>
        ({ permissions }: chrome.permissions.Permissions) => {
          if (!permissions?.includes(key)) return
          changed = true
          allowed = grant
        }
      Reflect.set(chrome, key, () => (allowed ? methods : undefined))
      chrome.permissions.onAdded.addListener(update(true))
      chrome.permissions.onRemoved.addListener(update(false))
      void chrome.permissions.contains({ permissions: [key] }).then(
        (granted) => {
          if (!changed) allowed = granted
        },
        () => {},
      )
    }
  }
  if (
    !chrome.pageCapture?.saveAsMHTML &&
    (manifest.permissions?.includes('pageCapture') ||
      manifest.optional_permissions?.includes('pageCapture'))
  ) {
    // Chrome returns a Blob with no declared type. Create it inside the
    // requesting extension page or worker, never in a web page.
    installPermissionAPI('pageCapture', {
      saveAsMHTML(details: chrome.pageCapture.SaveDetails, callback?: (archive?: Blob) => void) {
        return invoke(
          api.saveAsMHTML(details).then((data) => new Blob([data])),
          callback,
        )
      },
    })
  }
  if (
    !chrome.browsingData?.settings &&
    (manifest.permissions?.includes('browsingData') ||
      manifest.optional_permissions?.includes('browsingData'))
  ) {
    type Options = chrome.browsingData.RemovalOptions
    const remove = (options: Options, types: chrome.browsingData.DataTypeSet, callback?: () => void) => {
      if (callback !== undefined && typeof callback !== 'function')
        throw new TypeError('Expected a function.')
      return complete(api.browsingRemove(options, types), callback)
    }
    const one =
      (key: keyof chrome.browsingData.DataTypeSet) => (options: Options, callback?: () => void) =>
        remove(options, { [key]: true }, callback)
    installPermissionAPI('browsingData', {
      settings: (callback?: Listener) => invoke(api.browsingSettings(), callback),
      remove,
      removeCache: one('cache'),
      removeCacheStorage: one('cacheStorage'),
      removeCookies: one('cookies'),
      removeDownloads: one('downloads'),
      removeFileSystems: one('fileSystems'),
      removeHistory: one('history'),
      removeIndexedDB: one('indexedDB'),
      removeLocalStorage: one('localStorage'),
      removeServiceWorkers: one('serviceWorkers'),
      // Reject unsupported removal requests through Chrome’s normal
      // promise and callback channels. Never silently report success.
      removeFormData: one('formData'),
      removePasswords: one('passwords'),
      removePluginData: one('pluginData'),
      removeWebSQL: one('webSQL'),
      removeAppcache: one('appcache'),
    })
  }
  if (
    chrome.downloads &&
    (manifest.permissions?.includes('downloads') || manifest.optional_permissions?.includes('downloads'))
  ) {
    // Chromium permits one listener per context. The callback is valid
    // after dispatch only when the listener explicitly returns true.
    type Naming = Parameters<typeof chrome.downloads.onDeterminingFilename.addListener>[0]
    let naming: Naming | undefined
    let detach: (() => void) | undefined
    const determine = {
      addListener(listener: Naming) {
        if (typeof listener !== 'function') throw new TypeError('Expected a function.')
        if (naming) throw Error('Too many listeners.')
        naming = listener
        detach = api.downloadsDetermine((key, item) => {
          if (typeof key !== 'string') return
          let replied = false
          const suggest: Parameters<Naming>[1] = (result) => {
            if (replied) {
              console.error('suggestCallback may not be called more than once.')
              return
            }
            replied = true
            // An uncloneable suggestion must release the download too.
            const decline = () => api.downloadsSuggest(key, undefined).catch(() => {})
            try {
              void api.downloadsSuggest(key, result).catch(decline)
            } catch {
              void decline()
            }
          }
          try {
            const answer: unknown = listener(item as chrome.downloads.DownloadItem, suggest)
            if (answer !== true && !replied) suggest()
          } catch (error) {
            if (!replied) suggest()
            console.error(error)
          }
        })
      },
      removeListener(listener: Naming) {
        if (!naming || naming !== listener) return
        detach?.()
        detach = undefined
        naming = undefined
      },
      hasListeners: () => !!naming,
      hasListener: (listener: Naming) => !!naming && naming === listener,
    }
    const fileMethod = (name: string, fn: (id: number) => Promise<void>) =>
      function (id: number, callback?: () => void) {
        if (
          arguments.length > 2 ||
          !Number.isInteger(id) ||
          id < -2147483648 ||
          id > 2147483647 ||
          (callback != null && typeof callback !== 'function')
        )
          throw TypeError(
            'Error in invocation of downloads.' +
              name +
              '(integer downloadId, optional function callback): No matching signature.',
          )
        return invoke(fn(id), callback ? () => callback() : undefined)
      }
    Object.assign(chrome.downloads, {
      onDeterminingFilename: determine,
      download: method(api.downloadsDownload),
      search: method(api.downloadsSearch),
      erase: method(api.downloadsErase),
      getFileIcon: (
        id: number,
        options?: chrome.downloads.GetFileIconOptions | ((url?: string) => void),
        callback?: (url?: string) => void,
      ) =>
        typeof options === 'function'
          ? invoke(api.downloadsGetFileIcon(id), options)
          : invoke(api.downloadsGetFileIcon(id, options), callback),
      pause: method(api.downloadsPause),
      resume: method(api.downloadsResume),
      cancel: method(api.downloadsCancel),
      open: fileMethod('open', api.downloadsOpen),
      removeFile: fileMethod('removeFile', api.downloadsRemoveFile),
      acceptDanger: fileMethod('acceptDanger', api.downloadsAcceptDanger),
      setUiOptions(options: chrome.downloads.UiOptions, callback?: () => void) {
        const name =
          'Error in invocation of downloads.setUiOptions(downloads.UiOptions options, optional function callback): '
        if (
          !options ||
          typeof options !== 'object' ||
          Array.isArray(options) ||
          arguments.length > 2 ||
          (callback != null && typeof callback !== 'function')
        )
          throw TypeError(name + 'No matching signature.')
        const prefix = name + "Error at parameter 'options': "
        const extra = Object.keys(options).find((key) => key !== 'enabled')
        if (extra !== undefined) throw TypeError(prefix + "Unexpected property: '" + extra + "'.")
        const enabled = options.enabled
        if (enabled == null) throw TypeError(prefix + "Missing required property 'enabled'.")
        if (typeof enabled !== 'boolean') {
          const type = Array.isArray(enabled)
            ? 'array'
            : Number.isInteger(enabled)
              ? 'integer'
              : typeof enabled
          throw TypeError(
            prefix + "Error at property 'enabled': Invalid type: expected boolean, found " + type + '.',
          )
        }
        // A successful void callback receives no positional result.
        return invoke(api.downloadsSetUiOptions(enabled), callback ? () => callback() : undefined)
      },
      setShelfEnabled(enabled: boolean) {
        if (arguments.length !== 1 || typeof enabled !== 'boolean')
          throw TypeError(
            'Error in invocation of downloads.setShelfEnabled(boolean enabled): No matching signature.',
          )
        void api.downloadsSetShelfEnabled(enabled).catch(() => {})
      },
      show(id: number) {
        if (arguments.length !== 1 || !Number.isInteger(id) || id < -2147483648 || id > 2147483647)
          throw new TypeError(
            'Error in invocation of downloads.show(integer downloadId): No matching signature.',
          )
        if (id <= 0) return
        void api.downloadsShow(id).catch(() => {})
      },
      showDefaultFolder() {
        if (arguments.length)
          throw new TypeError(
            'Error in invocation of downloads.showDefaultFolder(): No matching signature.',
          )
        void api.downloadsShowFolder().catch(() => {})
      },
    })
  }
  const optionalReader =
    manifest.manifest_version === 3 && manifest.optional_permissions?.includes('tts')
  if (chrome.tts && (manifest.permissions?.includes('tts') || optionalReader) && !chrome.tts.speak) {
    type SpeechEvent = (value: chrome.tts.TtsEvent) => void
    const callbacks = new Map<string, SpeechEvent>()
    let unsubscribe: (() => void) | undefined
    function release() {
      unsubscribe?.()
      unsubscribe = undefined
    }
    // The speaker drops revoked work without an event. One listener per
    // reader releases every outstanding callback when that grant ends.
    if (optionalReader)
      chrome.permissions.onRemoved.addListener((change) => {
        if (!change.permissions?.includes('tts')) return
        callbacks.clear()
        release()
      })
    function remove(token: string) {
      callbacks.delete(token)
      if (!callbacks.size) release()
    }
    function listen(token: string, fn: SpeechEvent) {
      callbacks.set(token, fn)
      unsubscribe ??= api.speechEvent((key, evt, final) => {
        if (typeof key !== 'string') return
        const send = callbacks.get(key)
        if (!send) return
        if (final) remove(key)
        if (evt) send(evt as chrome.tts.TtsEvent)
      })
    }
    const control = (name: string) => () => {
      void api.speech(name).catch(() => {})
    }
    Object.assign(chrome.tts, {
      speak(text: string, options: chrome.tts.SpeakOptions | (() => void) = {}, callback?: () => void) {
        if (typeof options === 'function') {
          callback = options
          options = {}
        }
        const { onEvent, ...settings } = options
        if (onEvent !== undefined && typeof onEvent !== 'function')
          throw new TypeError('Expected an event callback.')
        const token = onEvent ? crypto.randomUUID() : undefined
        if (onEvent && token) listen(token, onEvent)
        const result = api.speech('speak', token, text, settings).catch((error) => {
          if (token) remove(token)
          throw error
        })
        return invoke(result, callback)
      },
      getVoices: (callback?: Listener) => invoke(api.speech('voices'), callback),
      isSpeaking: (callback?: Listener) => invoke(api.speech('speaking'), callback),
      onVoicesChanged: event(api.voicesChanged),
      pause: control('pause'),
      resume: control('resume'),
      stop: control('stop'),
    })
  }
  if (
    chrome.declarativeContent &&
    manifest.permissions?.includes('declarativeContent') &&
    !chrome.declarativeContent.onPageChanged
  ) {
    // These constructors run in the extension's own world. Only rule
    // definitions cross the bridge. Images are bounded raw RGBA samples.
    class PageStateMatcher {
      constructor(options: chrome.declarativeContent.PageStateMatcherProperties) {
        if (
          !options ||
          typeof options !== 'object' ||
          Object.keys(options).some((k) => !['pageUrl', 'css', 'isBookmarked'].includes(k))
        )
          throw new TypeError('Expected page state conditions.')
        Object.assign(this, options)
      }
      instanceType = 'declarativeContent.PageStateMatcher'
    }
    class ShowAction {
      instanceType = 'declarativeContent.ShowAction'
    }
    class ShowPageAction {
      instanceType = 'declarativeContent.ShowPageAction'
    }
    class SetIcon {
      instanceType = 'declarativeContent.SetIcon'
      imageData: Record<string, string> = {}
      constructor({ imageData }: { imageData: ImageData | Record<string, ImageData> }) {
        const entries = imageData instanceof ImageData ? { [imageData.width]: imageData } : imageData
        for (const [k, picture] of Object.entries(entries)) {
          if (
            !(picture instanceof ImageData) ||
            picture.width !== picture.height ||
            picture.width > 128 ||
            k !== String(picture.width)
          )
            throw new TypeError('Expected square ImageData.')
          let raw = ''
          for (let i = 0; i < picture.data.length; i += 4096)
            raw += String.fromCharCode(...picture.data.subarray(i, i + 4096))
          this.imageData[k] = btoa(raw)
        }
      }
    }
    const change =
      (method: string) =>
      (...args: unknown[]) => {
        const callback = typeof args.at(-1) === 'function' ? (args.pop() as Listener) : undefined
        if (args.length > 1)
          throw new TypeError('Expected rules or identifiers and an optional callback.')
        return invoke(api.pageRules(method, args[0]), callback)
      }
    Object.assign(chrome.declarativeContent, {
      PageStateMatcher,
      ShowAction,
      ShowPageAction,
      SetIcon,
      onPageChanged: { addRules: change('add'), getRules: change('get'), removeRules: change('remove') },
    })
  }
  if (chrome.notifications) {
    if (
      manifest.permissions?.includes('notifications') ||
      manifest.optional_permissions?.includes('notifications')
    ) {
      for (const [name, fn] of Object.entries(api.notifications)) {
        Object.assign(chrome.notifications, {
          [name]: (...args: unknown[]) => {
            const callback = typeof args.at(-1) === 'function' ? (args.pop() as Listener) : undefined
            return invoke(fn(...args), callback)
          },
        })
      }
      for (const [name, signal] of Object.entries(api.notificationEvents)) {
        Object.assign(chrome.notifications, { [name]: event(signal) })
      }
    } else {
      // The pinned host freezes the chrome namespace before our preload.
      // Remove the ungranted methods from its existing module too.
      for (const key of Object.keys(chrome.notifications))
        Reflect.deleteProperty(chrome.notifications, key)
    }
  }
  if (
    manifest.permissions?.includes('tabGroups') ||
    manifest.optional_permissions?.includes('tabGroups')
  ) {
    const groups = api.groups
    const edit =
      (fn: typeof groups.update) =>
      (id: number, options: unknown, callback?: (result: unknown) => void) =>
        invoke(fn(id, options), callback)
    const tabGroups = {
      TAB_GROUP_ID_NONE: -1,
      get: method(groups.get),
      query: method(groups.query),
      update: edit(groups.update),
      move: edit(groups.move),
      onCreated: event(groups.created),
      onRemoved: event(groups.removed),
      onMoved: event(groups.moved),
      onUpdated: event(groups.updated),
    }
    if (chrome.tabGroups) Object.assign(chrome.tabGroups, tabGroups)
    else if (Object.isExtensible(chrome)) Object.assign(chrome, { tabGroups })
  }
  if (
    chrome.declarativeNetRequest &&
    manifest.permissions?.some(
      (p) => p === 'declarativeNetRequest' || p === 'declarativeNetRequestWithHostAccess',
    )
  ) {
    // Let Chromium validate every update and own the dynamic list. Only
    // refresh the browser matcher after the native operation succeeds.
    const dnr = chrome.declarativeNetRequest as typeof chrome.declarativeNetRequest & {
      getDisabledRuleIds(settings: { rulesetId: string }): Promise<number[]>
    }
    function update<T>(fn: (input: T) => Promise<void>, refresh: (input: T) => Promise<unknown>) {
      return (input: T, callback?: () => void) =>
        invoke(
          fn(input)
            .then(() => refresh(input))
            .then(() => undefined),
          callback,
        )
    }
    const session = dnr.getSessionRules.bind(dnr)
    const disabled = dnr.getDisabledRuleIds?.bind(dnr)
    Object.assign(dnr, {
      setExtensionActionOptions: (
        options: chrome.declarativeNetRequest.ExtensionActionOptions,
        callback?: () => void,
      ) =>
        invoke(
          api.networkRules('badge', options).then(() => undefined),
          callback,
        ),
      getEnabledRulesets: (callback?: (v: unknown) => void) =>
        invoke(api.networkRules('enabled'), callback),
      updateDynamicRules: update(dnr.updateDynamicRules.bind(dnr), () => api.networkRules('dynamic')),
      updateSessionRules: update(dnr.updateSessionRules.bind(dnr), async () =>
        api.networkRules('session', await session()),
      ),
      updateEnabledRulesets: update<chrome.declarativeNetRequest.UpdateRulesetOptions>(
        dnr.updateEnabledRulesets.bind(dnr),
        (value) => api.networkRules('select', value),
      ),
      updateStaticRules: update<chrome.declarativeNetRequest.UpdateStaticRulesOptions>(
        dnr.updateStaticRules.bind(dnr),
        async ({ rulesetId }) =>
          api.networkRules('skip', { id: rulesetId, disabled: await disabled({ rulesetId }) }),
      ),
    })
  }
  if (manifest.permissions?.includes('search') || manifest.optional_permissions?.includes('search')) {
    const search = {
      Disposition: { CURRENT_TAB: 'CURRENT_TAB', NEW_TAB: 'NEW_TAB', NEW_WINDOW: 'NEW_WINDOW' },
      query: (options: chrome.search.QueryInfo, callback?: () => void) =>
        invoke(api.searchQuery(options), callback),
    }
    installPermissionAPI('search', search)
  }
  if (manifest.manifest_version === 3 && manifest.action && chrome.action) {
    type Done = (value: unknown) => void
    const toggle = (op: string) => (id?: number | Done, callback?: Done) =>
      typeof id === 'function' ? invoke(api.button(op), id) : invoke(api.button(op, id), callback)
    const get = (op: string) => (details?: chrome.action.TabDetails | Done, callback?: Done) =>
      typeof details === 'function'
        ? invoke(api.button(op), details)
        : invoke(api.button(op, details?.tabId), callback)
    // Let Chromium parse CSS colors in both a worker and a document.
    // Two distinct starting colors distinguish invalid input from black.
    function components(input: unknown) {
      if (typeof input !== 'string' || input.length > 256) return input
      const context = new OffscreenCanvas(1, 1).getContext('2d')
      if (!context) return input
      context.fillStyle = '#010101'
      context.fillStyle = input
      const parsed = context.fillStyle
      context.fillStyle = '#020202'
      context.fillStyle = input
      if (context.fillStyle !== parsed) return null
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    }
    const set =
      (op: string, key: string) =>
      (details: Record<string, unknown> & { tabId?: number }, callback?: Done) => {
        const value = details[key]
        return invoke(
          api.button(op, details.tabId, key === 'color' ? components(value) : value),
          callback,
        )
      }
    async function setIcon(details: chrome.action.TabIconDetails) {
      const { tabId, path, imageData } = details
      if (!imageData) {
        if (!path) throw Error('Expected an icon path or ImageData.')
        return api.buttonIcon({ tabId, path })
      }
      if (path) throw Error('Specify either path or imageData.')
      let pixels = 0
      async function encode(image: ImageData) {
        if (
          !(image instanceof ImageData) ||
          image.width < 1 ||
          image.height < 1 ||
          image.width > 512 ||
          image.height > 512 ||
          (pixels += image.width * image.height) > 524288
        )
          throw Error('Invalid icon image.')
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')
        if (!context) throw Error('Cannot draw this icon.')
        context.putImageData(image, 0, 0)
        const blob = await canvas.convertToBlob({ type: 'image/png' })
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = () => reject(Error('Failed to read extension image.'))
          reader.readAsDataURL(blob)
        })
      }
      if (imageData instanceof ImageData)
        return api.buttonIcon({ tabId, imageData: await encode(imageData) })
      const sizes = Object.entries(imageData)
      if (!sizes.length || sizes.length > 16) throw Error('Invalid icon sizes.')
      const encoded: Record<string, string> = {}
      for (const [size, image] of sizes) {
        if (!/^[1-9][0-9]{0,2}$/.test(size)) throw Error('Invalid icon size.')
        encoded[size] = await encode(image)
      }
      return api.buttonIcon({ tabId, imageData: encoded })
    }
    Object.assign(chrome.action, {
      enable: toggle('enable'),
      disable: toggle('disable'),
      isEnabled: toggle('isEnabled'),
      getUserSettings: (callback?: Done) => invoke(api.button('getUserSettings'), callback),
      onUserSettingsChanged: event(api.buttonChanged),
      openPopup: (options?: chrome.action.OpenPopupOptions | Done, callback?: Done) =>
        typeof options === 'function'
          ? invoke(api.buttonPopup(), options)
          : invoke(api.buttonPopup(options), callback),
      getTitle: get('getTitle'),
      setTitle: set('setTitle', 'title'),
      getPopup: get('getPopup'),
      setPopup: set('setPopup', 'popup'),
      getBadgeText: get('getBadgeText'),
      setBadgeText: set('setBadgeText', 'text'),
      getBadgeTextColor: get('getBadgeTextColor'),
      setBadgeTextColor: set('setBadgeTextColor', 'color'),
      getBadgeBackgroundColor: get('getBadgeBackgroundColor'),
      setBadgeBackgroundColor: set('setBadgeBackgroundColor', 'color'),
      setIcon: (details: chrome.action.TabIconDetails, callback?: Done) =>
        invoke(setIcon(details), callback),
    })
  }
  const optionalMenu =
    manifest.optional_permissions?.includes('contextMenus') &&
    !manifest.permissions?.includes('contextMenus')
  if (chrome.contextMenus && (manifest.permissions?.includes('contextMenus') || optionalMenu)) {
    type Key = string | number
    type Handler = NonNullable<chrome.contextMenus.CreateProperties['onclick']>
    const handlers = new Map<Key, Handler>()
    const parents = new Map<Key, Key>()
    let next = 0
    let listening = false
    const clearMenu = () => {
      handlers.clear()
      parents.clear()
    }
    if (optionalMenu)
      chrome.permissions.onRemoved.addListener(({ permissions }) => {
        if (permissions?.includes('contextMenus')) clearMenu()
      })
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
        return invoke(api.editMenu('removeAll').then(clearMenu), callback)
      },
    })
  }
  if (
    manifest.manifest_version === 3 &&
    (manifest.permissions?.includes('sidePanel') || manifest.optional_permissions?.includes('sidePanel'))
  ) {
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
    SPLIT_VIEW_ID_NONE: -1,
    MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND: 2,
    captureVisibleTab(
      first?: number | chrome.tabs.CaptureVisibleTabOptions | ((data?: string) => void),
      second?: chrome.tabs.CaptureVisibleTabOptions | ((data?: string) => void),
      callback?: (data?: string) => void,
    ) {
      const id = typeof first === 'number' ? first : undefined
      const options =
        typeof first === 'object' && first ? first : typeof second === 'object' ? second : undefined
      const done = typeof first === 'function' ? first : typeof second === 'function' ? second : callback
      return invoke(api.captureVisibleTab(id, options), done)
    },
    get: method(api.getTab),
    remove(ids: number | number[], callback?: () => void) {
      if (callback != null && typeof callback !== 'function') throw TypeError('Expected a callback.')
      return complete(api.removeTabs(ids), callback)
    },
    create: optional(api.createTab),
    update(
      first: number | chrome.tabs.UpdateProperties,
      second?: chrome.tabs.UpdateProperties | ((tab: unknown) => void),
      callback?: (tab: unknown) => void,
    ) {
      const hasSlot = first == null || typeof first === 'number'
      const props = hasSlot ? second : first
      const done = hasSlot ? callback : second
      if (!props || typeof props !== 'object' || Array.isArray(props))
        throw TypeError('Expected tab update properties.')
      if (done != null && typeof done !== 'function') throw TypeError('Expected a callback.')
      return invoke(api.updateTab(typeof first === 'number' ? first : undefined, props), done)
    },
    createSplit: method(api.createSplit),
    unsplit: method(api.unsplit),
    goBack: historyStep(api.goBack),
    goForward: historyStep(api.goForward),
    reload(
      first?: number | chrome.tabs.ReloadProperties | (() => void),
      second?: chrome.tabs.ReloadProperties | (() => void),
      callback?: () => void,
    ) {
      const id = typeof first === 'number' ? first : undefined
      if (first !== undefined && !['number', 'object', 'function'].includes(typeof first))
        throw TypeError('Expected a tab ID or reload properties.')
      if (second !== undefined && typeof second !== 'object' && typeof second !== 'function')
        throw TypeError('Expected reload properties or a callback.')
      const options = typeof first === 'object' ? first : typeof second === 'object' ? second : undefined
      const done = typeof first === 'function' ? first : typeof second === 'function' ? second : callback
      return complete(api.reload(id, options), done)
    },
    detectLanguage: read(api.detectLanguage),
    getZoom: read(api.getZoom),
    getZoomSettings: read(api.getZoomSettings),
    setZoomSettings(
      id: number | chrome.tabs.ZoomSettings,
      settings?: chrome.tabs.ZoomSettings | (() => void),
      callback?: () => void,
    ) {
      return typeof id === 'number'
        ? invoke(api.setZoomSettings(id, settings as chrome.tabs.ZoomSettings), callback)
        : invoke(
            api.setZoomSettings(undefined, id),
            typeof settings === 'function' ? settings : undefined,
          )
    },
    setZoom(id: number, factor?: number | (() => void), callback?: () => void) {
      return typeof factor === 'number'
        ? invoke(api.setZoom(id, factor), callback)
        : invoke(api.setZoom(undefined, id), factor)
    },
    highlight(options: chrome.tabs.HighlightInfo, callback?: (window: unknown) => void) {
      return invoke(api.highlight(options), callback)
    },
    group: method(api.groups.group),
    ungroup: method(api.groups.ungroup),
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
    discard: read(api.discard),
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
  // This preload also runs in ordinary page frames. Only initialize
  // the bundled URL matcher in extension pages and background workers.
  const { navigationSignals } =
    require('./extensionNavigation') as typeof import('./extensionNavigation')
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
    inactive: () => ipcRenderer.invoke('crx-msg', extensionId, 'management.inactive'),
    installed: signal('management.onInstalled'),
    uninstalled: signal('management.onUninstalled'),
    notifications: Object.fromEntries(
      ['create', 'update', 'clear', 'getAll', 'getPermissionLevel'].map((name) => [
        name,
        (...args: unknown[]) =>
          ipcRenderer.invoke('crx-msg', extensionId, 'notifications.' + name, ...args),
      ]),
    ),
    notificationEvents: Object.fromEntries(
      ['onClicked', 'onButtonClicked', 'onClosed', 'onPermissionLevelChanged'].map((name) => [
        name,
        signal('notifications.' + name),
      ]),
    ),
    frame: (details: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'webNavigation.getFrame', details),
    navigation: navigationSignals(signal),
    acceptLanguages: () => ipcRenderer.invoke('crx-msg', extensionId, 'arc.acceptLanguages'),
    speech: (op: string, token?: string, text?: string, options?: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'arc.speech', op, token, text, options),
    speechEvent: signal('tts.onEvent'),
    voicesChanged: signal('tts.onVoicesChanged'),
    pageRules: (op: string, value: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'arc.pageRules', op, value),
    lifecycle:
      process.type === 'service-worker'
        ? (listen: (version: string, events: LoadEvents) => void) => {
            ipcRenderer.on(
              'arc:extension-loaded',
              (_event, id: string, version: string, events: LoadEvents) => {
                if (extensionId === id) listen(version, events)
              },
            )
          }
        : undefined,
    networkRules: (op: string, input?: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'arc.requestRules', op, input),
    button: (op: string, tab?: number, value?: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'browserAction.state', op, tab, value),
    buttonIcon: (details: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'browserAction.setIcon', details),
    buttonPopup: (options?: chrome.action.OpenPopupOptions) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'browserAction.openPopup', options),
    buttonChanged: signal('action.onUserSettingsChanged'),
    editMenu: (op: string, id?: string | number, settings?: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'contextMenus.change', op, id, settings),
    saveAsMHTML: (details: chrome.pageCapture.SaveDetails) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'pageCapture.saveAsMHTML', details),
    captureVisibleTab: (id?: number, options?: chrome.tabs.CaptureVisibleTabOptions) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.captureVisibleTab', id, options),
    getTab: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.get', id),
    removeTabs: (ids: number | number[]) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.remove', ids),
    goBack: (id?: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.goBack', id),
    goForward: (id?: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.goForward', id),
    reload: (id?: number, options?: chrome.tabs.ReloadProperties) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.reload', id, options),
    detectLanguage: (id?: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.detectLanguage', id),
    highlight: (options: chrome.tabs.HighlightInfo) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.highlight', options),
    windows: {
      remove: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'windows.remove', id),
      get: (id: number, options?: chrome.windows.QueryOptions) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.get', id, options),
      current: (options?: chrome.windows.QueryOptions) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.getCurrent', options),
      last: (options?: chrome.windows.QueryOptions) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.getLastFocused', options),
      all: (options?: chrome.windows.QueryOptions) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.getAll', options),
      create: (options?: chrome.windows.CreateData) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.create', options),
      update: (id: number, options: chrome.windows.UpdateInfo) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'windows.update', id, options),
    },
    searchQuery: (query: chrome.search.QueryInfo) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'search.query', query),
    keyword: {
      start: signal('omnibox.onInputStarted'),
      change: signal('omnibox.onInputChanged'),
      enter: signal('omnibox.onInputEntered'),
      cancel: signal('omnibox.onInputCancelled'),
      delete: signal('omnibox.onDeleteSuggestion'),
      set: (value: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'omnibox.setDefaultSuggestion', value),
      suggest: (ticket: string, values: unknown[]) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'omnibox.sendSuggestions', ticket, values),
    },
    privacy: {
      get: (name: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'privacy.get', name, details),
      set: (name: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'privacy.set', name, details),
      clear: (name: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'privacy.clear', name, details),
      changes: {
        hyperlinkAuditingEnabled: signal('privacy.hyperlinkAuditingEnabled.onChange'),
        referrersEnabled: signal('privacy.referrersEnabled.onChange'),
        doNotTrackEnabled: signal('privacy.doNotTrackEnabled.onChange'),
        networkPredictionEnabled: signal('privacy.networkPredictionEnabled.onChange'),
        webRTCIPHandlingPolicy: signal('privacy.webRTCIPHandlingPolicy.onChange'),
        searchSuggestEnabled: signal('privacy.searchSuggestEnabled.onChange'),
        translationServiceEnabled: signal('privacy.translationServiceEnabled.onChange'),
        autofillSettings: signal('privacy.autofillSettings.onChange'),
        autofillEnabled: signal('privacy.autofillEnabled.onChange'),
        autofillAddressEnabled: signal('privacy.autofillAddressEnabled.onChange'),
        autofillCreditCardEnabled: signal('privacy.autofillCreditCardEnabled.onChange'),
      },
    },
    fonts: {
      get: (name: string, details?: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'fontSettings.get', name, details),
      set: (name: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'fontSettings.set', name, details),
      clear: (name: string, details?: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'fontSettings.clear', name, details),
      list: () => ipcRenderer.invoke('crx-msg', extensionId, 'fontSettings.getFontList'),
      changes: {
        Font: signal('fontSettings.onFontChanged'),
        DefaultFontSize: signal('fontSettings.onDefaultFontSizeChanged'),
        DefaultFixedFontSize: signal('fontSettings.onDefaultFixedFontSizeChanged'),
        MinimumFontSize: signal('fontSettings.onMinimumFontSizeChanged'),
      },
    },
    sites: {
      categories: Object.keys(contentTypes),
      get: (type: string, value: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'contentSettings.get', type, value),
      set: (type: string, value: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'contentSettings.set', type, value),
      clear: (type: string, value: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'contentSettings.clear', type, value),
      resources: (type: string) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'contentSettings.getResourceIdentifiers', type),
    },
    readingList: {
      query: (options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'readingList.query', options),
      addEntry: (options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'readingList.addEntry', options),
      updateEntry: (options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'readingList.updateEntry', options),
      removeEntry: (options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'readingList.removeEntry', options),
      onEntryAdded: signal('readingList.onEntryAdded'),
      onEntryUpdated: signal('readingList.onEntryUpdated'),
      onEntryRemoved: signal('readingList.onEntryRemoved'),
    },
    bookmarks: {
      get: (ids: unknown) => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.get', ids),
      getTree: () => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.getTree'),
      getSubTree: (id: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.getSubTree', id),
      getChildren: (id: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.getChildren', id),
      getRecent: (count: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.getRecent', count),
      search: (query: unknown) => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.search', query),
      create: (entry: unknown) => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.create', entry),
      update: (id: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.update', id, details),
      move: (id: string, details: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.move', id, details),
      remove: (id: string) => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.remove', id),
      removeTree: (id: string) => ipcRenderer.invoke('crx-msg', extensionId, 'bookmarks.removeTree', id),
      onCreated: signal('bookmarks.onCreated'),
      onChanged: signal('bookmarks.onChanged'),
      onMoved: signal('bookmarks.onMoved'),
      onRemoved: signal('bookmarks.onRemoved'),
      onChildrenReordered: signal('bookmarks.onChildrenReordered'),
      onImportBegan: signal('bookmarks.onImportBegan'),
      onImportEnded: signal('bookmarks.onImportEnded'),
    },
    recent: (filter?: chrome.sessions.Filter) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sessions.getRecentlyClosed', filter),
    devices: (filter?: chrome.sessions.Filter) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'sessions.getDevices', filter),
    reopen: (id?: string) => ipcRenderer.invoke('crx-msg', extensionId, 'sessions.restore', id),
    recentChanged: signal('sessions.onChanged'),
    topSites: () => ipcRenderer.invoke('crx-msg', extensionId, 'topSites.get'),
    browsingSettings: () => ipcRenderer.invoke('crx-msg', extensionId, 'browsingData.settings'),
    browsingRemove: (
      options: chrome.browsingData.RemovalOptions,
      types: chrome.browsingData.DataTypeSet,
    ) => ipcRenderer.invoke('crx-msg', extensionId, 'browsingData.remove', options, types),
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
    downloadsDetermine: signal('downloads.onDeterminingFilename'),
    downloadsSuggest: (key: string, value: unknown) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.suggestFilename', key, value),
    downloadsDownload: (options: chrome.downloads.DownloadOptions) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.download', options),
    downloadsSearch: (query: chrome.downloads.DownloadQuery) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.search', query),
    downloadsErase: (query: chrome.downloads.DownloadQuery) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.erase', query),
    downloadsGetFileIcon: (id: number, options?: chrome.downloads.GetFileIconOptions) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.getFileIcon', id, options),
    downloadsPause: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.pause', id),
    downloadsResume: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.resume', id),
    downloadsCancel: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.cancel', id),
    downloadsOpen: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.open', id),
    downloadsRemoveFile: (id: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.removeFile', id),
    downloadsAcceptDanger: (id: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.acceptDanger', id),
    downloadsSetUiOptions: (enabled: boolean) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.setUiOptions', enabled),
    downloadsSetShelfEnabled: (enabled: boolean) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'downloads.setShelfEnabled', enabled),
    downloadsShow: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.show', id),
    downloadsShowFolder: () => ipcRenderer.invoke('crx-msg', extensionId, 'downloads.showDefaultFolder'),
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
    groups: {
      group: (options: unknown) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.group', options),
      ungroup: (ids: unknown) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.ungroup', ids),
      get: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabGroups.get', id),
      query: (options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'tabGroups.query', options),
      update: (id: number, options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'tabGroups.update', id, options),
      move: (id: number, options: unknown) =>
        ipcRenderer.invoke('crx-msg', extensionId, 'tabGroups.move', id, options),
      created: signal('tabGroups.onCreated'),
      removed: signal('tabGroups.onRemoved'),
      moved: signal('tabGroups.onMoved'),
      updated: signal('tabGroups.onUpdated'),
    },
    highlighted: signal('tabs.onHighlighted'),
    zoomChanged: signal('tabs.onZoomChange'),
    getZoom: (id?: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.getZoom', id),
    getZoomSettings: (id?: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.getZoomSettings', id),
    setZoomSettings: (id: number | undefined, settings: chrome.tabs.ZoomSettings) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.setZoomSettings', id, settings),
    setZoom: (id: number | undefined, factor: number) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.setZoom', id, factor),
    moved: signal('tabs.onMoved'),
    attached: signal('tabs.onAttached'),
    detached: signal('tabs.onDetached'),
    move: (ids: number | number[], options: chrome.tabs.MoveProperties) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.move', ids, options),
    createTab: (options?: chrome.tabs.CreateProperties) =>
      ipcRenderer.invoke('crx-msg', extensionId, 'tabs.create', options),
    updateTab: (id: number | undefined, options: chrome.tabs.UpdateProperties) =>
      id === undefined
        ? ipcRenderer.invoke('crx-msg', extensionId, 'tabs.update', options)
        : ipcRenderer.invoke('crx-msg', extensionId, 'tabs.update', id, options),
    createSplit: (ids: number[]) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.createSplit', ids),
    unsplit: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.unsplit', id),
    discard: (id?: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.discard', id),
    duplicate: (id: number) => ipcRenderer.invoke('crx-msg', extensionId, 'tabs.duplicate', id),
  }
  if (process.contextIsolated) {
    contextBridge.executeInMainWorld({ func: install, args: [api] })
    contextBridge.executeInMainWorld({ func: extensionConstants })
  } else {
    install(api)
    extensionConstants()
  }
}
