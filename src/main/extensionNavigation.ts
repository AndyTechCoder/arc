import { hasOptional } from './extensionPermissions'
import { randomBytes } from 'node:crypto'
import { webFrameMain, type Session, type WebContents, type WebFrameMain } from 'electron'
import { sourceURL, webURL } from '../shared/urls'
import { possibleSource } from './sourceDocument'
import { liveKinds, NavigationKinds, takeAddressIntent, type NavigationIntent } from './navigationKinds'
import { whenMainNavigation } from './windows'
import { extensionCaller, extensionHost, handleBrowserRequest } from './extensionHost'

type DocumentState = {
  id: string
  url: string
  completed?: boolean
  ready?: boolean
  error?: boolean
}
type Query = { tabId?: number; frameId?: number; documentId?: string }
type Notification = { tabId: number; frameId: number; url: string; timeStamp: number }

const live = (frame?: WebFrameMain | null): frame is WebFrameMain =>
  !!frame && !frame.isDestroyed() && !frame.detached
const numberOf = (frame: WebFrameMain) => (frame.parent ? frame.frameTreeNodeId : 0)

// The host returns one placeholder for every document. Keep identities in
// memory with the actual frame, never in the Sidebar or browsing history.
const documents = new WeakMap<WebFrameMain, DocumentState>()
function newDocument(frame: WebFrameMain, url: string) {
  // Chromium serializes an opaque 128-bit document ID as 32 uppercase
  // hex characters. A frame's token, unlike a document, survives reloads.
  const page: DocumentState = { id: randomBytes(16).toString('hex').toUpperCase(), url }
  documents.set(frame, page)
  return page
}
function pageFor(frame: WebFrameMain) {
  return documents.get(frame) ?? newDocument(frame, frame.url)
}
function ancestry(frame: WebFrameMain) {
  const parent = frame.parent
  return {
    frameId: numberOf(frame),
    frameType: parent ? 'sub_frame' : 'outermost_frame',
    parentFrameId: parent ? numberOf(parent) : -1,
    ...(parent && { parentDocumentId: pageFor(parent).id }),
    documentLifecycle: 'active',
  }
}
function describe(frame: WebFrameMain) {
  const page = pageFor(frame)
  return {
    ...ancestry(frame),
    processId: frame.processId,
    documentId: page.id,
    errorOccurred: !!page.error,
    url: page.url,
  }
}
function inspectable(frame: WebFrameMain) {
  for (let cursor: WebFrameMain | null = frame; cursor; cursor = cursor.parent) {
    if (!live(cursor)) return false
    const page = pageFor(cursor)
    if (!webURL(page.url) || (!page.error && !webURL(cursor.url))) return false
  }
  return true
}

export function bindExtensionNavigation(ses: Session) {
  const host = extensionHost(ses)?.ctx
  if (!host) return
  const { store, router } = host
  const permitted = (id: string) => {
    const ext = ses.extensions.getExtension(id)
    return (
      !!ext &&
      ((Array.isArray(ext.manifest.permissions) && ext.manifest.permissions.includes('webNavigation')) ||
        hasOptional(ses, ext, 'webNavigation'))
    )
  }
  const tracked = (tab: WebContents | undefined): tab is WebContents =>
    !!tab && !tab.isDestroyed() && tab.session === ses && store.tabs.has(tab)
  const find = (id: number) => (Number.isInteger(id) ? store.getTabById(id) : undefined)
  const frames = (tab: WebContents | undefined) =>
    tracked(tab) && !sourceURL(tab.getURL()) && live(tab.mainFrame)
      ? tab.mainFrame.framesInSubtree.filter(live)
      : []
  const all = (tab: WebContents | undefined) => frames(tab).filter(inspectable).map(describe)

  handleBrowserRequest(ses, 'webNavigation.getAllFrames', (_original, event, input) => {
    if (!permitted(extensionCaller(event).id)) return []
    const { tabId } = (input ?? {}) as Query
    const tab = tabId === undefined ? undefined : find(tabId)
    return tracked(tab) ? all(tab) : null
  })
  handleBrowserRequest(ses, 'webNavigation.getFrame', (_original, event, input) => {
    if (!permitted(extensionCaller(event).id)) return null
    const { tabId, frameId, documentId } = (input ?? {}) as Query
    if (documentId === undefined && (tabId === undefined || frameId === undefined))
      throw Error('Either documentId or both tabId and frameId must be specified.')
    if (
      documentId !== undefined &&
      (typeof documentId !== 'string' || !/^[0-9a-f]{32}$/i.test(documentId) || /^0+$/.test(documentId))
    )
      throw Error('Invalid documentId.')
    const tabs = tabId === undefined ? store.tabs : [find(tabId)]
    for (const tab of tabs) {
      for (const frame of frames(tab)) {
        if (frameId !== undefined && numberOf(frame) !== frameId) continue
        if (!inspectable(frame)) continue
        if (documentId !== undefined && pageFor(frame).id !== documentId.toUpperCase()) continue
        const { frameId: _frame, processId: _process, ...detail } = describe(frame)
        return detail
      }
    }
    return null
  })

  // Electron exposes redirects, history positions and frame lifetimes,
  // but no PageTransition enum. A browser action supplies its own kind.
  const redirects = new WeakMap<WebContents, Set<number>>()
  const position = (tab: WebContents) => ({
    index: tab.navigationHistory.getActiveIndex(),
    count: tab.navigationHistory.length(),
    url: webURL(tab.getURL())?.href,
  })
  const started = new WeakMap<WebContents, NavigationIntent>()
  function transition(tab: WebContents, frame: WebFrameMain, committed: boolean, url: string) {
    const redirected = !!(committed && redirects.get(tab)?.delete(numberOf(frame)))
    if (frame.parent)
      return {
        transitionType:
          liveKinds.get(tab)?.child(position(tab), numberOf(frame), url) ?? 'auto_subframe',
        transitionQualifiers: redirected ? ['server_redirect'] : [],
      }
    const start = started.get(tab)
    started.delete(tab)
    return liveKinds.get(tab)?.update(position(tab), {
      committed,
      redirected,
      ...start,
      urlAt: (index) => tab.navigationHistory.getEntryAtIndex(index)?.url,
    })
  }

  // Some versions of the host expose this namespace to every extension.
  // Check the installed manifest again at delivery, including after reload.
  const send = (name: string, details: object) => {
    const listeners = router.listeners.get(name)
    if (!listeners?.length) return
    for (const id of new Set(listeners.map((listener) => listener.extensionId)))
      if (permitted(id)) router.sendEvent(id, name, details)
  }
  // A source request and a normal request can have the same network
  // URL. Wait for the visible address before delivering a possible
  // source event. Preserve event order when the document is a website.
  const deferred = new WeakMap<WebContents, object>()
  const broadcast = router.broadcastEvent.bind(router)
  router.broadcastEvent = (name, ...args) => {
    if (!name.startsWith('webNavigation.')) return broadcast(name, ...args)
    const detail = args[0] as Notification
    const tab = find(detail.tabId)
    if (!tracked(tab)) return
    // The host treats the first navigation in a tab as a new target.
    // Only the browser knows when a real child tab is adopted.
    if (name === 'webNavigation.onCreatedNavigationTarget') return
    const frame =
      detail.frameId === 0 ? tab.mainFrame : frames(tab).find((f) => numberOf(f) === detail.frameId)
    if (!live(frame)) return
    const base = { tabId: tab.id, timeStamp: detail.timeStamp, ...ancestry(frame) }
    const url = detail.url
    if (name === 'webNavigation.onBeforeNavigate') {
      redirects.get(tab)?.delete(base.frameId)
      if (!frame.parent) deferred.delete(tab)
      if (webURL(url) && (!frame.parent || inspectable(frame.parent))) {
        const before = { ...base, processId: -1, url }
        if (!frame.parent && possibleSource(tab, url)) deferred.set(tab, before)
        else send(name, before)
      }
      return
    }
    const committed = name === 'webNavigation.onCommitted'
    const source = sourceURL(tab.getURL())
    if (committed && !frame.parent) {
      const before = deferred.get(tab)
      deferred.delete(tab)
      if (before && !source) send('webNavigation.onBeforeNavigate', before)
    }
    if (source) return
    const page = committed ? newDocument(frame, url) : pageFor(frame)
    if (page.error) return
    const inPage = name === 'webNavigation.onHistoryStateUpdated'
    if (inPage) {
      const prior = page.url
      if (prior !== url && prior.split('#', 1)[0] === url.split('#', 1)[0])
        name = 'webNavigation.onReferenceFragmentUpdated'
      page.url = url
    }
    if (frame.parent && !inspectable(frame)) return
    const changes = committed || inPage ? transition(tab, frame, committed, page.url) : undefined
    if (!frame.parent && !inspectable(frame)) return
    if (name === 'webNavigation.onDOMContentLoaded') {
      if (page.ready) return
      page.ready = true
    } else if (name === 'webNavigation.onCompleted') {
      if (page.completed) return
      page.completed = true
    } else if (!inPage && !committed) return
    // Chromium can finish a child while the top-level page is still
    // loading. The host supplies the tab URL for both, so use the frame.
    send(name, {
      ...base,
      processId: frame.processId,
      url: page.url,
      documentId: page.id,
      ...changes,
    })
  }
  store.on('tab-added', (tab) => {
    if (!tracked(tab)) return
    if (live(tab.mainFrame)) pageFor(tab.mainFrame)
    liveKinds.set(tab, new NavigationKinds(position(tab)))
    let cause: NavigationIntent | undefined
    tab.ipc.on('arc:navigation-cause', (event, value: unknown, append: unknown) => {
      if (!tracked(tab) || event.senderFrame !== tab.mainFrame || !inspectable(tab.mainFrame)) return
      const intent =
        value === 'form_submit' || value === 'client_redirect' || value === 'link' ? value : undefined
      cause = intent || append === true ? { intent, push: append === true } : undefined
    })
    whenMainNavigation(tab, ({ url }) => {
      const address = takeAddressIntent(tab, url)
      const intent = address ? { intent: address } : cause
      cause = undefined
      if (intent) started.set(tab, intent)
      else started.delete(tab)
    })
    const pending = new Set<number>()
    redirects.set(tab, pending)
    tab.on('did-redirect-navigation', ({ frame, isSameDocument }) => {
      if (!isSameDocument && live(frame)) pending.add(numberOf(frame))
    })
    tab.on('did-stop-loading', () => {
      deferred.delete(tab)
      cause = undefined
      started.delete(tab)
      pending.clear()
    })
    tab.on('did-fail-load', (_event, code, description, url, main, pid, routing) => {
      if (!tracked(tab) || !webURL(url)) return
      if (main && (possibleSource(tab, url) || sourceURL(tab.getURL()))) {
        deferred.delete(tab)
        return
      }
      const frame = main ? tab.mainFrame : webFrameMain.fromId(pid, routing)
      if (!live(frame) || (frame.parent && !inspectable(frame.parent))) return
      // A cancellation (e.g. clicking a second link) leaves the old
      // document intact. An error page is a new committed document,
      // and the host does not send onCommitted for it.
      const failed = code !== -3 && frame.url === url ? newDocument(frame, url) : undefined
      if (failed) {
        failed.error = true
        if (main) {
          started.delete(tab)
          liveKinds.get(tab)?.update(position(tab), { committed: true })
        }
      }
      send('webNavigation.onErrorOccurred', {
        ...ancestry(frame),
        tabId: tab.id,
        url,
        processId: -1,
        documentId: failed?.id ?? '0'.repeat(32),
        timeStamp: Date.now(),
        error: /^ERR_[A-Z0-9_]+$/.test(description)
          ? 'net::' + description
          : description || 'net::ERR_FAILED',
      })
    })
  })
  targetSenders.set(ses, (source, child, url) => {
    if (!tracked(source) || !tracked(child) || !webURL(url) || !webURL(source.getURL())) return
    send('webNavigation.onCreatedNavigationTarget', {
      sourceTabId: source.id,
      sourceProcessId: source.mainFrame.processId,
      sourceFrameId: 0,
      tabId: child.id,
      url,
      timeStamp: Date.now(),
    })
  })
}

type TargetSender = (source: WebContents, child: WebContents, url: string) => void
const targetSenders = new WeakMap<Session, TargetSender>()
export function createdNavigationTarget(source: WebContents, child: WebContents, url: string) {
  if (!source.isDestroyed()) targetSenders.get(source.session)?.(source, child, url)
}
