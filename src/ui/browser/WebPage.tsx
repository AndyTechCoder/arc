import { redirectVisit } from '../../shared/redirectVisit'
import { HistoryShield } from './HistoryShield'
import { pageIcon } from './favicon'
import { useAutomaticPicture } from './useAutomaticPicture'
import { maxEnabled } from '../../shared/max'
import { savingPower } from '../../shared/battery'
import { sitePermission } from '../../shared/permissions'
import { defaultZoom } from '../../shared/pageZoom'
import { requestedZoom } from '../../shared/extensionZoom'
import { developer } from './site'
import { mountPage, nativeBoost } from './nativePage'
import { watchLinkFrame } from './LinkPreview'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  considerTranslation,
  disposeTranslation,
  translateBatch,
  watchTranslationOffers,
} from './translate'
import { HoverCard } from './HoverCard'
import { PermissionCard } from './PermissionCard'
import { BoostZap } from '../tools/BoostZap'
import { FindBar, foundInPage, findInPage } from './FindBar'
import { useToolbarSample } from './toolbarColor'
import { swipeHistory } from './historySwipe'
import { TriangleAlert } from 'lucide-react'
import { NetworkError } from './NetworkError'
import { bookmark, MAX_PANES } from '../../shared/workspace'
import { extensionDocumentId, extensionDocumentKey, packageId } from '../../shared/extensionOptions'
import { extensionPage } from '../../shared/extensionPanel'
import { filePartition, localFile } from '../../shared/localFile'
import { displayURL, documentURL, hostOf, sourceURL, webURL } from '../../shared/urls'
import { visualBoost } from './boost'
import { activeBoost, styleForSite, tintFor } from '../../shared/boost'
import { pageTheme, siteThemeCSS } from '../../shared/siteTheme'
import type { Boost, ID } from '../../shared/types'
import {
  current,
  get,
  guestState,
  liveViews,
  notifyError,
  pageById,
  request,
  toast,
  update,
  useUI,
  type GuestState,
  type BrowserState,
} from '../store'
import { gripArea } from '../../shared/windowDrag'
import { sampleGuest } from '../sidebar/useEdge'
import { pressingRow } from '../sidebar/press'
import {
  backgroundNotice,
  changeActivePage,
  guestAction,
  handleLink,
  openDocument,
  openURL,
  routeBackgroundRedirect,
} from './navigation'

function boostStyle(boost: Boost | undefined, origin: string) {
  if (!boost) return ''
  const rules: string[] = []
  if (boost.font)
    rules.push(
      '*:not(i, .material-symbols-outlined, .material-icons, [class*="icon"], svg *) {font-family:' +
        boost.font +
        ' !important;}',
    )
  if (boost.case !== 'none') rules.push('body, body * {text-transform:' + boost.case + ' !important;}')
  for (const selector of boost.hidden) rules.push(selector + ' {display:none !important;}')
  const personal = styleForSite(boost, origin)
  // @import in an approved sheet must precede all other style rules.
  if (boost.cssOrigin && personal) return personal + '\n' + rules.join('\n')
  return rules.join('\n') + '\n' + personal
}

function change(id: ID, edit: (runtime: GuestState) => void) {
  if (!get().awake[id] || get().awake[id].elsewhere) return
  update((s) => {
    if (s.awake[id]) edit(s.awake[id])
  })
}

function logVisit(id: ID, count: boolean, pending?: GuestState['pendingVisit']) {
  const s = get()
  const page = pageById(s, id)
  const runtime = s.awake[id]
  // A 404 is absent from both History and chrome.history. Ignore later
  // title and icon callbacks too, even if an earlier visit succeeded.
  if (page && runtime && webURL(page.url) && !runtime.error && runtime.httpResponseCode !== 404) {
    const status = runtime.httpResponseCode ?? -1
    void request('visit', {
      profileId: runtime.profileId,
      page: bookmark(page),
      guestId: count ? liveViews.get(id)?.getWebContentsId() : undefined,
      count,
      transition: pending?.kind,
      attribution: pending && redirectVisit(pending.url, page.url, pending.kind, pending.redirects),
      failed: status >= 400 && status < 600,
    }).catch(notifyError)
  }
}

function engage(id: ID) {
  // A click in a sibling WebContentsView does not move DOM focus in
  // the sidebar. Finish an inline rename before collapsing its owner.
  if (get().editing) document.querySelector<HTMLInputElement>('.sidebar .line-edit')?.blur()
  update((s) => {
    const { tab } = current(s)
    if (tab) changeActivePage(s, tab, id)
    s.multi = []
    s.library = undefined
    s.sidebarRing = undefined
    if (s.edge && !document.querySelector('.sidebar:hover')) s.edge = false
    if (s.panel?.kind === 'bar' || s.panel?.kind === 'site') s.panel = undefined
  })
}

// Extension tabs keep a path-free sidebar address for every internal
// route. A fragment or query in the options UI can contain private state.
function sidebarAddress(id: ID, url: string) {
  if (!url.startsWith('chrome-extension://')) return url
  const address = get().awake[id]?.initialURL
  const extension = address && extensionDocumentId(address)
  return address && extension && extensionPage(extension, URL.parse(url)) ? address : url
}

// Joint history can grow when a child navigates or a script pushes
// another entry with the very same address.
function syncHistoryButtons(view: Electron.WebviewTag, id: ID) {
  const state = get().awake[id]
  const back = view.canGoBack()
  const forward = view.canGoForward()
  if (!state || (state.back === back && state.forward === forward)) return
  change(id, (runtime) => {
    runtime.back = back
    runtime.forward = forward
  })
}

function updateLocation(view: Electron.WebviewTag, id: ID, target: string, sameDocument = false) {
  const url = sidebarAddress(id, target)
  if (!documentURL(url) || get().awake[id]?.elsewhere) return
  const { resuming, pendingVisit, hasDocument } = get().awake[id] ?? {}
  // A state rewrite can change the Back stack without visiting a new
  // address. Keep the controls in sync, but avoid incrementing History or
  // reranking suggestions every time a page saves its scroll position.
  const previous = sameDocument && hasDocument && !pendingVisit ? pageById(get(), id) : undefined
  const stateOnly = previous?.url === url
  const title = view.getTitle()
  if (stateOnly && title && previous.title === title && !resuming && !get().awake[id]?.openingTab) {
    syncHistoryButtons(view, id)
    return
  }
  let routed: ReturnType<typeof routeBackgroundRedirect>
  update((s) => {
    const p = pageById(s, id)
    const runtime = s.awake[id]
    if (!p || !runtime) return
    if (!sameDocument && runtime.openingTab?.routeRedirect) routed = routeBackgroundRedirect(s, id, url)
    // Retain a known sample through reload, history state changes and
    // session restore. A different document starts on its own canvas.
    if (!sameDocument && p.url !== url) delete p.toolbarColor
    // Keep an icon through a reload or same-document update. Even on
    // the same display host a different port or scheme can have its
    // own artwork. Clear it before logging the new document's visit.
    if (!sameDocument && p.favicon && p.url !== url) {
      const previous = webURL(p.url)
      if (!previous || previous.origin !== webURL(url)?.origin) p.favicon = undefined
    }
    if (hostOf(p.url) !== hostOf(url)) {
      p.developer = undefined
      p.zoom = undefined
      runtime.color = undefined
    }
    // A scroll restoration, a History API rewrite to the current address
    // and a resumed page aren't fresh navigations in the Command Bar.
    if (!stateOnly && !resuming) {
      const status = runtime.httpResponseCode ?? -1
      if (webURL(url) && !runtime.error && (status < 400 || status >= 600))
        runtime.lastNavigation = Date.now()
      else delete runtime.lastNavigation
    }
    runtime.hasDocument = true
    delete runtime.pendingVisit
    delete runtime.openingTab
    delete runtime.resuming
    p.url = url
    p.title =
      localFile(url)?.title ?? (title || (extensionDocumentId(url) && p.title) || displayURL(url))
    runtime.back = view.canGoBack()
    runtime.forward = view.canGoForward()
    // Another pane can keep the pointer over a link while this page
    // navigates. A state-only update leaves its own link intact too.
    if (!stateOnly && s.status?.pageId === id) s.status = undefined
  })
  if (routed) backgroundNotice(routed.id, routed.spaceId)
  if (!stateOnly) logVisit(id, !resuming, pendingVisit)
}

function bindPage(view: Electron.WebviewTag, id: ID, ready: () => void) {
  let iconRevision = 0
  const connected = () => liveViews.get(id) === view && view.isConnected
  // did-start-loading also fires when a subframe starts long after the
  // document is usable. Only full main-frame navigations own the Stop button.
  view.addEventListener('did-start-navigation', (e) => {
    if (!connected() || !e.isMainFrame || e.isInPlace || !documentURL(sidebarAddress(id, e.url))) return
    change(id, (runtime) => {
      if (!runtime.loading || runtime.hasDocument) runtime.loadStart = performance.now()
      runtime.loading = true
      runtime.highlight = false
      // Only a matching navigation consumes a Command Bar or reload intent.
      // Subsequent server redirects commit with the initiating kind.
      if (runtime.pendingVisit) {
        if (runtime.pendingVisit.url !== e.url) delete runtime.pendingVisit
        else delete runtime.pendingVisit.redirects
      }
      runtime.error = undefined
    })
  })
  view.addEventListener('did-redirect-navigation', (e) => {
    if (!connected() || !e.isMainFrame || !get().awake[id]?.pendingVisit) return
    change(id, ({ pendingVisit }) => {
      if (pendingVisit) pendingVisit.redirects = (pendingVisit.redirects ?? 0) + 1
    })
  })
  view.addEventListener('dom-ready', () => {
    if (!connected()) return
    view.dataset.guestId = String(view.getWebContentsId())
    change(id, (runtime) => {
      runtime.guestId = view.getWebContentsId()
      delete runtime.waitingForFrame
    })
    ready()
    const search = get().find
    if (
      search?.pageId === id &&
      search.pending &&
      search.requestId === undefined &&
      current().page?.id === id
    )
      findInPage(undefined, search.query)
  })
  let paintRevision = 0
  function waitForPaint() {
    const revision = ++paintRevision
    // A replacement can keep the previous document's last frame until
    // Chromium clears it to white. Leave a fast frame swap uninterrupted.
    // For a slow replacement use the same canvas as a newly opened tab.
    if (!get().awake[id]?.painted) return
    window.setTimeout(() => {
      if (revision !== paintRevision || !connected()) return
      change(id, (runtime) => {
        runtime.painted = false
      })
    }, 100)
  }
  function reveal(revision: number) {
    if (revision === paintRevision && connected() && !get().awake[id]?.painted)
      change(id, (r) => {
        r.painted = true
      })
  }
  function complete() {
    if (!connected() || !get().awake[id]?.loading) return
    change(id, (runtime) => {
      runtime.loading = false
      delete runtime.pendingVisit
      runtime.forward = view.canGoForward()
      runtime.back = view.canGoBack()
    })
    if (get().awake[id]?.hasDocument) logVisit(id, false)
    // PDF viewers and empty documents can finish without a paint entry.
    const revision = ++paintRevision
    if (!get().awake[id]?.painted)
      requestAnimationFrame(() => requestAnimationFrame(() => reveal(revision)))
  }
  view.addEventListener('did-finish-load', complete)
  // An aborted load may never emit did-finish-load.
  view.addEventListener('did-stop-loading', complete)
  view.addEventListener('did-navigate', (e) => {
    iconRevision++
    if (connected()) {
      // Chromium reports the underlying request in did-navigate. Its
      // visible address identifies a source document, including on Back,
      // redirects and reload. Keep the request out of the web visit path.
      const committed = sourceURL(view.getURL())?.href ?? e.url
      waitForPaint()
      disposeTranslation(id)
      if (get().peekClose?.id === id || get().toast?.retry?.pageId === id)
        update((s) => {
          if (s.peekClose?.id === id) s.peekClose = undefined
          if (s.toast?.retry?.pageId === id) s.toast = undefined
        })
      if (get().find?.pageId === id)
        update((s) => {
          // Only a committed new address closes Find. A reload keeps the
          // field mounted but invalidates the old document's result IDs.
          if (pageById(s, id)?.url !== sidebarAddress(id, committed)) s.find = undefined
          else if (s.find?.query) {
            s.find.requestId = undefined
            s.find.current = 0
            s.find.matches = 0
            s.find.pending = true
          }
        })
      change(id, (r) => {
        // Electron 45 forwards the response on both webview and
        // WebContents. Its webview event type only declares the URL.
        r.httpResponseCode = (
          e as Electron.DidNavigateEvent & { httpResponseCode?: number }
        ).httpResponseCode
        delete r.language
        delete r.media
        delete r.mediaStarted
        delete r.waitingForPicture
        delete r.playerDismissed
        r.audible = false
      })
      updateLocation(view, id, committed)
    }
  })
  // Frame history changes affect Back and Forward. They must not
  // replace the tab address, add a main-page visit or restart loading.
  function childNavigation() {
    if (!connected()) return
    syncHistoryButtons(view, id)
  }
  view.addEventListener('did-frame-navigate', (e) => {
    if (!e.isMainFrame) childNavigation()
  })
  view.addEventListener('did-navigate-in-page', (e) => {
    if (!e.isMainFrame) childNavigation()
    else if (connected()) updateLocation(view, id, e.url, true)
  })
  view.addEventListener('page-title-updated', (event) => {
    if (
      !event.title ||
      !connected() ||
      get().awake[id]?.error ||
      !documentURL(sidebarAddress(id, view.getURL()))
    )
      return
    update((s) => {
      const page = pageById(s, id)
      if (!page) return
      page.title = localFile(page.url)?.title ?? event.title.slice(0, 800)
      if (page.home && page.home.url === page.url) page.home.title = page.title
    })
    logVisit(id, false)
  })
  view.addEventListener('page-favicon-updated', async (event) => {
    if (!connected() || localFile(view.getURL()) || sourceURL(view.getURL())) return
    const revision = ++iconRevision
    const active = () => connected() && iconRevision === revision && !get().awake[id]?.error
    const icon = await pageIcon(view.getWebContentsId(), event.favicons, active)
    if (!icon || !active()) return
    update((s) => {
      const page = pageById(s, id)
      if (!page) return
      page.favicon = icon
      if (page.home && page.url === page.home.url) page.home.favicon = icon
    })
    logVisit(id, false)
  })
  view.addEventListener('did-fail-load', (e) => {
    if (!e.isMainFrame || e.errorCode === -3 || !connected()) return
    const source = sourceURL(view.getURL())
    const failed = source?.href ?? e.validatedURL
    update((s) => {
      const runtime = s.awake[id]
      const page = pageById(s, id)
      if (!runtime || !page) return
      // A committed Chromium error page has its own Back/Forward entry
      // but does not emit did-navigate. Keep that entry out of History.
      runtime.loading = false
      runtime.guestId = view.getWebContentsId()
      runtime.back = view.canGoBack()
      runtime.forward = view.canGoForward()
      delete runtime.resuming
      delete runtime.pendingVisit
      delete runtime.waitingForFrame
      delete runtime.openingTab
      runtime.error = { code: e.errorCode, reason: e.errorDescription, url: failed }
      if ((source || webURL(failed)) && page.url !== failed) {
        page.url = failed
        page.title = displayURL(failed)
        page.favicon = undefined
      }
    })
  })
  view.addEventListener('render-process-gone', ({ details }) => {
    if (!connected()) return
    paintRevision++
    disposeTranslation(id)
    change(id, (r) => {
      // A renderer that ended before DOM ready (or before handoff) can
      // still reload in the same WebContents and keep its navigation stack.
      r.guestId = view.getWebContentsId()
      r.loading = false
      r.audible = false
      r.painted = false
      r.back = view.canGoBack()
      r.forward = view.canGoForward()
      delete r.waitingForFrame
      delete r.resuming
      delete r.media
      delete r.mediaStarted
      delete r.waitingForPicture
      delete r.language
      delete r.highlight
      r.error = {
        code: 0,
        reason: details.reason,
        exitCode: details.exitCode,
        url: pageById(get(), id)?.url ?? r.initialURL,
      }
    })
  })
  view.addEventListener('focus', () => {
    if (view.dataset.nativePage !== undefined && (!view.closest('.page-frame.visible') || get().panel))
      return
    if (connected()) engage(id)
  })
  view.addEventListener('enter-html-full-screen', () => {
    update((s) => {
      s.edge = false
      s.mediaFullscreen = id
    })
  })
  view.addEventListener('leave-html-full-screen', () =>
    update((s) => {
      if (s.mediaFullscreen === id) {
        s.mediaFullscreen = undefined
        s.edge = false
      }
    }),
  )
  let hideTarget: number | undefined
  let generation = 0
  function linkTarget(url?: string) {
    if (!connected()) return
    if (url && !view.closest('.page-frame.visible')) return
    clearTimeout(hideTarget)
    if (!url && get().status?.pageId !== id) return
    generation++
    watchLinkFrame(view, url ? generation : 0)
    update((s) => {
      if (url) s.status = { pageId: id, url }
      // During the fade the address is already fitted. Freeze the click
      // instructions with it, even if a modifier is released off the link.
      else if (s.status?.pageId === id) s.status.leaving ??= { keys: s.linkKeys }
    })
    if (!url)
      hideTarget = window.setTimeout(() => {
        if (get().status?.pageId !== id || !get().status?.leaving) return
        update((s) => {
          s.status = undefined
        })
      }, 250)
  }
  view.addEventListener('update-target-url', (e) => linkTarget(webURL(e.url)?.href))
  view.addEventListener('found-in-page', (event) => {
    if (connected()) foundInPage(view, id, event.result)
  })
  view.addEventListener('ipc-message', ({ channel, args: [value] }) => {
    if (!connected()) return
    switch (channel) {
      case 'first-paint':
      case 'canvas-ink':
        if (channel === 'first-paint') paintRevision++
        change(id, (r) => {
          if (channel === 'first-paint') r.painted = true
          r.darkCanvas = value === true
        })
        break
      case 'link-frame-gone':
        if (value === generation) linkTarget()
        break
      case 'link':
        handleLink({ ...value, id: view.getWebContentsId() })
        break
      case 'edge-move':
        sampleGuest(view, value)
        break
      case 'history-swipe':
        swipeHistory(id, value.distance, value.released)
        break
      case 'engage':
        engage(id)
        break
      case 'language': {
        const previous = get().awake[id]?.language
        // A language update in flight when translation starts must
        // never tear down the current worker or its undo information.
        if (previous?.document === value.document && (previous?.pending || previous?.translated)) break
        disposeTranslation(id)
        change(id, (r) => {
          r.language = {
            document: value.document,
            code: value.code,
            offers: previous && previous.document === value.document ? previous.offers : undefined,
          }
        })
        break
      }
      case 'translation-batch':
        void translateBatch(id, value)
        break
      case 'highlight':
        change(id, (r) => {
          r.highlight = value === true
        })
        break
      case 'page-color':
        change(id, (r) => {
          r.color = value
        })
        break
      case 'notice':
        toast(value)
        break
      case 'capture-target':
        if (current().page?.id === id && get().panel?.kind === 'capture')
          window.dispatchEvent(new CustomEvent('captureTarget', { detail: value }))
        break
      case 'capture-gesture':
        if (current().page?.id === id && !get().panel && get().data.settings.captureGesture) {
          update((s) => {
            s.panel = { kind: 'capture', mode: 'area', box: value }
          })
        }
        break
      case 'media':
        change(id, (r) => {
          if (value?.playing && !r.media?.playing) {
            r.mediaStarted = performance.now()
            delete r.playerDismissed
          }
          if (!value) delete r.mediaStarted
          if (!value?.video || value.pip) delete r.waitingForPicture
          r.media = value ?? undefined
        })
        if (!value?.call && get().peekClose?.id === id && get().peekClose?.reason === 'call')
          update((s) => {
            s.peekClose = undefined
          })
        break
    }
  })
}

function allowHover(s: BrowserState) {
  return (
    s.options.mode === 'browser' &&
    !s.mediaFullscreen &&
    !s.panel &&
    !s.library &&
    !s.drag &&
    !s.sheet &&
    s.focused &&
    !s.editing &&
    !s.intro
  )
}

export const WebPage = memo(function WebPage({ id, visible }: { id: ID; visible: boolean }) {
  const element = useRef<HTMLDivElement>(null)
  const runtime = useUI((s) => s.awake[id])
  const page = useUI((s) => pageById(s, id))
  const settings = useUI((s) => s.data.settings)
  const profile = useUI((s) => s.data.profiles.find((p) => p.id === s.awake[id]?.profileId))
  const boost = useUI((s) => page && activeBoost(s.data, profile?.id, page.url))
  const design = useUI((s) => page && visualBoost(s, profile?.id, page))
  // A tab can return to this window with a new WebContents before it has
  // committed a document. Keep DOM readiness tied to the actual element.
  const [doc, setDoc] = useState<{ view: Electron.WebviewTag }>()
  const [emptyView, setEmptyView] = useState<Electron.WebviewTag>()
  const styleKey = useRef<string>('')
  const siteOrigin = webURL(page?.url ?? '')?.origin ?? ''
  const site = profile?.sites[siteOrigin]
  const lastFilters = useRef<{ view: Electron.WebviewTag; revision: string } | undefined>(undefined)
  const revision = [
    settings.blockAds,
    settings.blockTrackers,
    profile?.useExtensionBlocker,
    site?.blockAds,
    settings.blockCookieBanners,
    settings.filterRevision,
    JSON.stringify(settings.filterLists),
    page?.url,
  ].join('|')
  useEffect(() => {
    if (!doc || doc.view !== liveViews.get(id)) return
    const prior = lastFilters.current
    if (prior?.view === doc.view && prior.revision !== revision)
      void doc.view.send('refresh-filters').catch(() => {})
    lastFilters.current = { view: doc.view, revision }
  }, [doc, id, revision])
  const peekPage = useUI((s) => s.peek?.id === id)
  const little = useUI((s) => s.options.mode === 'little')
  const hoverCards = useUI((s) => maxEnabled(s, 'hoverCards') && allowHover(s))
  const preload = profile?.preloadPages === 'standard' || profile?.preloadPages === 'extended'
  const canPreload = useUI((s) => preload && visible && allowHover(s) && !s.peek && !savingPower(s))
  const confirmingPeek = useUI((s) => s.peekClose?.id === id)
  const retry = useUI((s) =>
    s.toast?.retry?.pageId === id && !s.toast.leaving ? s.toast.retry.stroke : undefined,
  )
  const pinned = !!page?.home
  const canSplit = useUI(
    (s) => visible && !s.peek && (current(s).tab?.pages.length ?? MAX_PANES) < MAX_PANES,
  )
  const active = useUI((s) => current(s).page?.id === id)
  const focused = useUI((s) => (s.focused ? s.focusRevision : undefined))
  const languageDocument = runtime?.language?.document
  const languageCode = runtime?.language?.code
  const offers = runtime?.language?.offers
  const offerProfile = visible || runtime?.language?.pending ? runtime?.profileId : undefined
  useEffect(() => {
    if (languageDocument && offerProfile && languageCode)
      return watchTranslationOffers(id, languageDocument, offerProfile)
    return
  }, [id, languageDocument, languageCode, offerProfile])
  useEffect(() => {
    if (
      active &&
      visible &&
      doc &&
      focused !== undefined &&
      languageDocument &&
      !runtime?.elsewhere &&
      runtime?.hasDocument
    )
      considerTranslation(id, languageDocument)
  }, [
    active,
    visible,
    doc,
    focused,
    id,
    languageDocument,
    languageCode,
    offers,
    runtime?.elsewhere,
    runtime?.hasDocument,
  ])
  const floating = useUI((s) => s.edge && visible)
  useEffect(() => {
    if (doc) void doc.view.send('floating-sidebar', floating).catch(() => {})
  }, [doc, floating])
  const elsewhere = runtime?.elsewhere
  useToolbarSample(
    id,
    doc,
    visible && !little && !elsewhere && !runtime?.loading && !!runtime?.hasDocument && !runtime?.error,
  )
  useLayoutEffect(() => {
    // Focus and "yield" arrive over separate IPC paths. React may batch a
    // brief blur/focus pair, or the prior reservation may resolve last.
    // Reconcile both signals against the native window before reclaiming.
    const profileId = runtime?.profileId
    const url = page?.url
    if (!visible || focused === undefined || !elsewhere || !profileId || !url) return
    let stale = false
    // When cycling through windows the compositor can briefly give each
    // one focus. Leave its thumbnail in place until focus has settled.
    const timer = window.setTimeout(() => {
      void request('canReclaim', { pageId: id, profileId, url })
        .then((mine) => {
          if (!mine || stale) return
          update((s) => {
            const p = pageById(s, id)
            const status = s.awake[id]
            if (
              !s.focused ||
              s.focusRevision !== focused ||
              !status?.elsewhere ||
              status.profileId !== profileId ||
              p?.url !== url
            )
              return
            const tab = current(s).tab
            const pane = s.selectedPanes[s.spaceId]
            if (pane && tab?.pages.some((p) => p.id === id)) changeActivePage(s, tab, pane)
            s.awake[id] = { ...guestState(p, profileId), waitingForFrame: true }
          })
        })
        .catch(notifyError)
    }, 55)
    return () => {
      clearTimeout(timer)
      stale = true
    }
  }, [visible, focused, elsewhere, id, runtime?.profileId, page?.url])
  const pictureStatus = useAutomaticPicture(site)
  const autoPip = settings.pictureInPicture && pictureStatus === 'allowed'
  // A paused session can stay in a card once it has reached the shelf.
  // Visiting the tab retires that card until playback starts again.
  const media = runtime?.media
  // Prepare controls for a sustained movie with sound. Short clips,
  // muted autoplay, calls and live capture streams stay on demand.
  const prepareVideo = useUI(
    (s) =>
      !!(
        s.platform === 'darwin' &&
        s.options.mode === 'browser' &&
        s.focused &&
        autoPip &&
        runtime?.audible &&
        media?.playing &&
        media.video &&
        !media.muted &&
        !media.call &&
        !media.pip &&
        media.duration > 5 &&
        !savingPower(s) &&
        !(settings.memorySaver?.enabled && settings.memorySaver.level === 2)
      ),
  )
  const windowVideo = media?.pip
    ? 'floating'
    : settings.pictureOnAppSwitch && media?.playing && media.video && !media.call
      ? 'playing'
      : undefined
  useLayoutEffect(() => {
    if (!media || !visible) return
    const wait = media.playing && media.video && !media.call && !media.pip && autoPip
    change(id, (r) => {
      if (!media.playing) delete r.mediaStarted
      // Arm this while the tab is still visible. The first render of the
      // next tab otherwise flashes a card before the PiP request even starts.
      if (wait) r.waitingForPicture = performance.now()
      else delete r.waitingForPicture
    })
  }, [id, visible, autoPip, media])
  const blockSound = sitePermission(profile, siteOrigin, 'sound')
  const muted = !!(page?.muted || site?.muted || blockSound === 'deny')
  const zoom = requestedZoom(runtime?.tabZoom, profile, page, design)
  const baseZoom = defaultZoom(profile)
  const jsonDisplay = profile && page && developer(page) ? (profile.jsonDisplay ?? 'device') : 'off'

  // Keep one guest per page ID. Reordering pins and splitting a tab changes
  // geometry only, so forms, scroll position, playback and back stacks survive.
  useLayoutEffect(() => {
    const parent = element.current
    const info = get().awake[id]
    if (!parent || !info || info.elsewhere) {
      setDoc(undefined)
      return
    }
    const view = document.createElement('webview') as Electron.WebviewTag
    view.setAttribute(
      'partition',
      filePartition(info.initialURL, info.profileId, get().options.mode === 'incognito') ??
        (get().options.mode === 'incognito' ? 'private-' : 'persist:arc-') + info.profileId,
    )
    // Route target=_blank and window.open to the main process's explicit
    // setWindowOpenHandler. Electron otherwise drops them before dispatch.
    view.setAttribute('allowpopups', '')
    view.setAttribute('aria-label', 'Web content')
    let unmount: (() => void) | undefined
    let removed = false
    if (info.discardKey) setDoc(undefined)
    bindPage(view, id, () => {
      if (removed) return
      setEmptyView(undefined)
      styleKey.current = ''
      setDoc({ view })
    })
    // Wait for Profile content scripts before the first page request, including
    // after a cold launch. A tab may have closed while the extensions loaded.
    void request('prepareGuest', {
      profileId: info.profileId,
      pageId: id,
      url: info.initialURL,
      transition: info.pendingVisit?.url === info.initialURL ? info.pendingVisit.kind : undefined,
      discard: info.guestId ? undefined : info.discardKey,
    })
      .then((registration) => {
        if (removed || !parent.isConnected) {
          if (registration?.native) void request('nativePage', { ...registration.native, op: 'dispose' })
          return
        }
        if (!registration) {
          change(id, (r) => {
            r.elsewhere = true
            r.loading = false
          })
          return
        }
        if (registration.resumed)
          change(id, (r) => {
            r.resuming = true
            r.waitingForFrame = true
          })
        if (!registration.native) view.setAttribute('src', registration.source)
        parent.append(view)
        liveViews.set(id, view)
        if (registration.native) unmount = mountPage(view, registration.native)
        // No document is loaded yet. The placeholder still needs sidebar
        // state and must wake on selection, even before dom-ready.
        if (info.discardKey || registration.unloaded) setEmptyView(view)
        const state = get()
        if (
          current(state).page?.id === id &&
          !state.panel &&
          !state.editing &&
          !state.sidebarRing &&
          // A press can wake a sleeping tab before the button comes
          // up. Giving the guest focus now would cancel the host drag.
          !pressingRow() &&
          !state.drag &&
          !state.find &&
          state.focused &&
          (!info.waitingForFrame || document.hasFocus())
        )
          view.focus()
      })
      .catch((error) => {
        if (removed) return
        if (!extensionDocumentId(info.initialURL)) return notifyError(error)
        change(id, (r) => {
          r.loading = false
          r.error = { code: -20, reason: 'Extension unavailable', url: info.initialURL }
        })
      })
    return () => {
      removed = true
      disposeTranslation(id)
      liveViews.delete(id)
      unmount?.()
      view.remove()
    }
  }, [
    id,
    runtime?.profileId,
    elsewhere,
    localFile(runtime?.initialURL ?? '')?.id,
    extensionDocumentKey(runtime?.initialURL ?? ''),
    runtime?.retryOptions,
    runtime?.discardKey,
  ])

  useEffect(() => {
    const view = liveViews.get(id)
    if (!view || !runtime?.guestId || (doc?.view !== view && emptyView !== view)) return
    if (doc?.view === view)
      void view
        .send('configure', {
          jsonDisplay,
          focusHighlight: !!profile?.focusHighlight && visible && active,
          tabsToLinks: profile?.tabsToLinks !== false,
          hoverCards,
          captureGesture: settings.captureGesture,
          optionLittle: settings.optionLittle,
          little,
          canSplit,
          peekPage,
          pinned,
          peek: settings.peek,
          shiftPeek: settings.shiftPeek,
          visible,
        })
        .catch(() => {})
    const configured = request('guestInfo', {
      id: runtime.guestId,
      canPreload,
      pinned,
      peekPage,
      confirmingPeek,
      retry,
      peek: settings.peek,
      shiftPeek: settings.shiftPeek,
      autoPip,
      caretBrowsing: profile?.caretBrowsing === true,
      windowVideo,
      prepareVideo,
      visible,
      active,
      muted,
      zoom,
      tabZoom: runtime.tabZoom,
      defaultZoom: baseZoom,
      language: languageDocument ? { document: languageDocument, code: languageCode ?? '' } : undefined,
      ticket: runtime.ticket,
    }).catch(() => false)
    if (doc?.view === view && !runtime.tabZoom && Math.abs(view.getZoomFactor() - zoom) > 0.0001)
      view.setZoomFactor(zoom)
    const waiting = get().awake[id]?.waitingForPicture
    if (!visible && waiting !== undefined) {
      const release = () => {
        if (get().awake[id]?.waitingForPicture === waiting)
          change(id, (r) => {
            delete r.waitingForPicture
          })
      }
      // A successful request is followed by enterpictureinpicture. A
      // declined request can show the fallback immediately. Bound the wait
      // for an unresponsive document or a missed browser event.
      const timeout = setTimeout(release, 1200)
      void configured.then((opened) => {
        if (opened === false) release()
      })
      return () => clearTimeout(timeout)
    }
    return undefined
  }, [
    doc,
    emptyView,
    runtime?.guestId,
    visible,
    active,
    runtime?.ticket,
    runtime?.tabZoom,
    settings.sleepMinutes,
    settings.memorySaver,
    settings.performanceAlerts,
    settings.freezeBackgroundTabs,
    settings.peek,
    settings.optionLittle,
    settings.captureGesture,
    jsonDisplay,
    hoverCards,
    canPreload,
    little,
    settings.shiftPeek,
    settings.pictureOnAppSwitch,
    autoPip,
    profile?.caretBrowsing,
    profile?.focusHighlight,
    profile?.tabsToLinks,
    windowVideo,
    prepareVideo,
    pinned,
    canSplit,
    peekPage,
    confirmingPeek,
    retry,
    id,
    muted,
    zoom,
    baseZoom,
    languageDocument,
    languageCode,
  ])

  const grip = useUI(
    (s) =>
      visible &&
      s.data.settings.dragFromTop &&
      !s.fullscreen &&
      !s.mediaFullscreen &&
      !s.library &&
      !s.panel &&
      !s.drag &&
      !s.edge &&
      !s.peek &&
      !s.intro,
  )
  useLayoutEffect(() => {
    const view = doc?.view
    const frame = view?.closest<HTMLElement>('.page-frame')
    const guest = runtime?.guestId
    if (!view || !frame || !guest || !grip) return
    const measure = () => {
      const page = view.getBoundingClientRect()
      const card = frame.getBoundingClientRect()
      const area = gripArea(page.width, page.top - card.top)
      void request('grip', { id: guest, area }).catch(() => {})
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(view)
    return () => {
      observer.disconnect()
      if (view.isConnected) void request('grip', { id: guest }).catch(() => {})
    }
  }, [grip, doc, runtime?.guestId])

  const palette = useUI((s) => {
    if (!s.data.settings.shareTheme || s.options.mode === 'incognito' || !runtime) return
    const owner =
      s.peek?.id === id ? s.peekOwner : Object.keys(s.parked).find((key) => s.parked[key].id === id)
    const spaceId = s.options.mode === 'little' ? (s.littleTarget ?? s.spaceId) : s.spaceId
    return pageTheme(s.data, id, runtime.profileId, spaceId, owner)
  })
  const systemDark = useUI((s) => s.dark)
  const sheet = useMemo(
    () => (palette ? siteThemeCSS(palette, settings.appearance, systemDark) : ''),
    [palette, settings.appearance, systemDark],
  )
  useEffect(() => {
    if (doc && doc.view === liveViews.get(id)) void doc.view.send('site-palette', sheet).catch(() => {})
  }, [doc, id, sheet])

  const tint = tintFor(design)
  useEffect(() => {
    const view = liveViews.get(id)
    if (view && doc?.view === view) void view.send('tint', tint).catch(() => {})
  }, [
    doc,
    id,
    tint?.strength,
    tint?.hue,
    tint?.darkOffset,
    tint?.brightness,
    tint?.contrast,
    tint?.saturation,
    tint?.invert,
  ])
  const css = boostStyle(design, siteOrigin)
  useEffect(() => {
    const view = liveViews.get(id)
    if (!view || doc?.view !== view) return
    const origin = webURL(view.getURL())?.origin
    if (!origin) return
    if (design?.cssOrigin && origin !== siteOrigin) return
    const refreshPaint = () => {
      if (liveViews.get(id) === view) void view.send('boost-style-applied').catch(() => {})
    }
    const style = nativeBoost(view, 'boostStyle', css, origin)
    if (style) {
      if (css) void style.then(refreshPaint).catch(() => {})
      else void style.catch(() => {})
      return
    }
    let disposed = false
    if (styleKey.current)
      void view
        .removeInsertedCSS(styleKey.current)
        .then(refreshPaint)
        .catch(() => {})
    styleKey.current = ''
    if (css)
      void view
        .insertCSS(css)
        .then((key) => {
          if (!disposed) {
            styleKey.current = key
            refreshPaint()
          } else if (view.isConnected && liveViews.get(id) === view)
            void view.removeInsertedCSS(key).catch(() => {})
        })
        .catch(() => {})
    return () => {
      disposed = true
    }
  }, [css, doc, id, siteOrigin, design?.cssOrigin])

  useEffect(() => {
    // JavaScript is local, per-site and opt-in. Never execute scripts from an import.
    const view = liveViews.get(id)
    if (!view || doc?.view !== view) return
    const origin = webURL(view.getURL())?.origin
    if (!origin) return
    const script =
      boost?.jsEnabled &&
      !boost.scriptDraft &&
      boost.js &&
      hostOf(view.getURL()) === boost.host &&
      origin === boost.jsOrigin
        ? boost.js
        : ''
    const applied = nativeBoost(view, 'boostScript', script, origin)
    if (applied) void applied.catch(notifyError)
    else if (script) void view.executeJavaScript(script).catch(notifyError)
  }, [doc, id, boost?.jsEnabled, boost?.host, boost?.jsOrigin, boost?.js, boost?.scriptDraft])

  return (
    <div
      className="web-container"
      ref={element}
      data-page-id={id}
      data-dark-canvas={runtime?.darkCanvas || undefined}
    >
      {!elsewhere && !runtime?.error && !runtime?.painted && (
        <div className="page-canvas" aria-hidden="true" />
      )}
      {visible && page && runtime && !runtime.error && (elsewhere || runtime.waitingForFrame) && (
        <Elsewhere
          key={runtime.profileId}
          id={id}
          url={page.url}
          profileId={runtime.profileId}
          waiting={!elsewhere}
        />
      )}
      <HistoryShield />
      {visible && !elsewhere && doc && !runtime?.error && <BoostZap id={id} doc={doc} />}
      {visible && !elsewhere && doc && !runtime?.error && hoverCards && (
        <HoverCard key={page?.url} view={doc.view} />
      )}
      {visible && !elsewhere && <FindBar id={id} />}
      {visible && !elsewhere && <PermissionCard pageId={id} />}
      {runtime?.error && <Failed id={id} error={runtime.error} />}
    </div>
  )
})

function Elsewhere({
  id,
  url,
  profileId,
  waiting,
}: {
  id: ID
  url: string
  profileId: ID
  waiting: boolean
}) {
  const [image, show] = useState<{ url: string; data: string }>()
  useEffect(() => {
    let canceled = false
    let detailed = false
    async function read(full = false) {
      if (canceled || detailed) return
      if (full) {
        const data = await request('sharedTabFrame', { pageId: id, profileId, url })
        if (canceled || detailed) return
        if (data) {
          detailed = true
          show({ url, data })
          return
        }
      }
      const pictures = await request('previews', { ids: [id] })
      if (!canceled && !detailed && pictures[id])
        show((last) => (last?.url === url ? last : { url, data: pictures[id] }))
    }
    void read()
    // The destination still needs to attach and position the live page.
    // Avoid a full-size read for brief focus changes while cycling windows.
    const settle = !waiting ? setTimeout(() => void read(true), 120) : undefined
    const timer = setTimeout(() => void read(!waiting), 900)
    const stop = window.arc.on('historyChanged', (target) => {
      if (target !== profileId) return
      canceled = true
      clearTimeout(settle)
      clearTimeout(timer)
      show(undefined)
    })
    return () => {
      canceled = true
      stop()
      clearTimeout(settle)
      clearTimeout(timer)
    }
  }, [id, url, profileId, waiting])
  if (waiting && image?.url !== url) return null
  return (
    <div
      className={'elsewhere' + (waiting ? ' restoring' : '')}
      role="img"
      aria-label={waiting ? 'Restoring tab' : 'Tab open in another window'}
    >
      {image?.url === url && <img alt="" draggable={false} src={image.data} />}
    </div>
  )
}

function Failed({ id, error }: { id: ID; error: NonNullable<GuestState['error']> }) {
  const file = localFile(error.url) ?? localFile(get().awake[id]?.initialURL ?? '')
  if (error.code === 0)
    return (
      <div className="load-failed sad-tab" role="alert">
        <div>
          <svg
            width="96"
            height="103"
            viewBox="0 0 96 103"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="13.94"
            strokeLinecap="round"
          >
            <path d="M7.5 7.1 34.25 33.75M34.25 7.1 7.5 33.55M61.9 7.1 88.65 33.75M88.65 7.1 61.9 33.55" />
            <path d="M11.75 95Q29.25 84.85 49.35 84.85T86.95 95" strokeWidth="14" />
          </svg>
          <h1>
            Tab crashed. Maybe{' '}
            <button
              type="button"
              aria-label="Reload"
              onClick={() => void guestAction('reload', pageById(get(), id))}
            >
              reload
            </button>{' '}
            the page?
          </h1>
        </div>
        {Number.isInteger(error.exitCode) && <small>Error code: {error.exitCode}</small>}
      </div>
    )
  if (extensionDocumentId(get().awake[id]?.initialURL ?? ''))
    return (
      <div className="load-failed" role="alert">
        <div>
          <TriangleAlert size={40} strokeWidth={1.5} />
          <h1>
            {packageId(get().awake[id]?.initialURL ?? '')
              ? 'Extension page unavailable'
              : 'Extension options unavailable'}
          </h1>
          <p>Check that this extension is installed and turned on in this Profile.</p>
          <div className="row">
            <button className="primary" onClick={() => openURL('arc://extensions')}>
              Manage Extensions
            </button>
            <button
              className="secondary"
              onClick={() => void guestAction('reload', pageById(get(), id))}
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  if (file)
    return (
      <div className="load-failed">
        <div>
          <TriangleAlert size={40} strokeWidth={1.5} />
          <h1>This file can’t be opened</h1>
          <p>“{file.title}” may have moved or changed. Choose the file again to open it here.</p>
          <div className="row">
            <button className="primary" onClick={() => void openDocument('', { replace: true })}>
              Choose File…
            </button>
            <button
              className="secondary"
              onClick={() => void guestAction('reload', pageById(get(), id))}
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  return (
    <NetworkError
      key={error.code + error.url}
      id={id}
      error={error}
      activate={() => {
        if (current().page?.id !== id) engage(id)
      }}
    />
  )
}
