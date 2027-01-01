import { shortcutCode } from '../shared/shortcutCode'
import { webFontPreferences } from '../shared/pageFonts'
import { documentDefaults } from '../shared/pageDefaults'
import { playAfterHandoff } from './playbackHandoff'
import { bindScriptFonts } from './pageFonts'
import { extensionFonts } from './extensionFonts'
import { extensionPrivacy } from './extensionPrivacy'
import { monitorCPU } from '../shared/backgroundCPU'
import { backgroundVisibility } from './backgroundCPU'
import { dismissExtensionPopup } from './extensionWindow'
import { noteDownloadGesture } from './downloads'
import { downloadInteraction } from './automaticDownloads'
import { savePage } from './savePage'
import { developerTools } from './devTools'
import { markPlayerOrigin, watchVideoPicture, hasFloatingVideo } from './videoPicture'
import { planControls } from './pictureControls'
import { updateWindowPicture } from './windowPicture'
import { documentPictureFocus, watchDocumentPicture } from './documentPicture'
import { adoptNativeChild, allowPinch, nativeEnabled, nativeView } from './nativePage'
import { whenMainCommit, whenDestroyed, whenMoved, whenMainNavigation } from './windows'
import { hostOfGuest } from './windows'
import { limitedBody } from '../shared/linkMetadata'
import { app, nativeTheme, screen, webContents, type WebContents, type Input } from 'electron'
import { join } from 'node:path'
import { popupFrame } from '../shared/popupFrame'
import { createdNavigationTarget } from './extensionNavigation'
import { menuHistoryLimit } from '../shared/backForward'
import { editFromBar } from './commandEditing'
import { bindingFor, keyStroke } from '../shared/commands'
import type { Events, Requests } from '../shared/bridge'
import { littleTabTarget, openSourceTab, watchChildLinks } from './childLinks'
import { pageSelection, quoteSelection } from '../shared/quotes'
import { extensionDocumentId } from '../shared/extensionOptions'
import { watchExtensionView } from './extensionViews'
import { extensionPage } from '../shared/extensionPanel'
import {
  hasExtensionDocument,
  launchExtensionDocument,
  extensionDocumentURL,
} from './extensionDocuments'
import { loadDocument } from './sourceDocument'
import { addressIntent } from './navigationKinds'
import { documentURL, routedSpace, secureWebOrigin, sourceURL, webURL } from '../shared/urls'
import { extensionBlock, updateGuestSound } from './extensionLimits'
import { checkSiteGrants, popupRule } from '../shared/permissions'
import { popupGesture, takePopupGesture, watchPopups, recordPopup, refreshBlockedPopups } from './popups'
import { filePartition, localFile } from '../shared/localFile'
import { documentSession, documentLocation } from './localDocuments'
import { trackOfflinePage } from './offlinePage'
import { configureExtensionTab, openingPane } from './extensionTabs'
import { pageTheme, siteThemeCSS } from '../shared/siteTheme'
import { backToReferrer, littleSpace, uid } from '../shared/workspace'
import { partition, send, type WindowContext } from './windows'
import { installed, selectGuest, trackGuest } from './extensions'
import { tabReady } from './extensionWindows'
import { trackField } from './formFields'
import { handleExtensionKey, pageMenu, windowAction } from './menus'
import { watchPageMedia, picture } from './pageMedia'
import { notePermissionVisit } from './permissionReview'
import { watchPlayer, exitPlayer } from './player'
import { scanSearch, watchSearch } from './searchDiscovery'
import { appLinkFocus, openAppLink, watchAppLinks } from './appLinks'
import { profileSession } from './sessions'
import { applyPageFilters } from './filters'
import { pageShortcuts } from './shortcutChoice'
import { deviceFocus, watchBluetooth } from './deviceChooser'
import { watchDisplay, displayFocus } from './display'
import { sheetFocus, sheetActive, cancelSheet } from './sheets'
import { watchPrompts } from './sitePrompt'
import { watchHttpAuth } from './httpAuth'
import { signInSheet } from './signInSheet'
import { watchPasskeys } from './passkeys'
import { watchDocument } from './unload'
import { paintedFrame } from './paint'
import { handleWindowDrag } from './windowDrag'
import { autoDiscardable } from './extensionRetention'
import { attachDiscard, deferNavigation, reserveDiscard, resumeDiscarded } from './discardedPage'
import { startNavigation, forgetNavigationEntry, stepPageHistory } from './navigationGuest'
import { reservePage, attachPage, ownsPage, stageChild } from './ownership'
import { setPreviewVisible, watchPreview } from './previews'
import { hoveringOrigin, linkPreloading } from './linkPreloading'
import { guestPreferences, launches, type Launch } from './guestInfo'
import { appKit } from './appKit'
import { toggleCaretBrowsing } from './caretBrowsing'
import { watchResponsiveness } from './responsiveness'
import { watchSecureConnection, returningFromWarning } from './secureConnection'
import { watchCertificateFailure } from './failedCertificate'
import { isSubmittedDocument, recoverConnection, reloadPage, watchSubmissions } from './resubmission'

const mac = process.platform === 'darwin'

export function visibleGuest(ctx: WindowContext, id: number) {
  if (!guestPreferences.get(id)?.visible) return
  return guestIfOwned(ctx, id)
}

// Passive observers can legitimately arrive a frame after handoff. Discard
// them without trying to configure, sample or control the new owner's page.
export function guestIfOwned(ctx: WindowContext, id: number) {
  const guest = webContents.fromId(id)
  return guest && !guest.isDestroyed() && hostOfGuest(guest) === ctx.window.webContents
    ? guest
    : undefined
}

export function ownedGuest(ctx: WindowContext, id: number) {
  const guest = guestIfOwned(ctx, id)
  if (!guest) throw Error('Tab is no longer available')
  return guest
}

// A scrolling split need not own keyboard focus. Only visible panes in the
// key window receive the boundary. The original wheel event chooses the pane.
export function scrollPhase(ctx: WindowContext, phase: Events['scrollPhase'] | Events['historyTravel']) {
  if (typeof phase === 'string') send(ctx, 'scrollPhase', phase)
  else send(ctx, 'historyTravel', phase)
  for (const entry of guestPreferences.values()) {
    if (!entry.visible) continue
    const guest = webContents.fromId(entry.id)
    if (guest && !guest.isDestroyed() && hostOfGuest(guest) === ctx.window.webContents)
      guest.send('history-phase', phase)
  }
}

export function configureGuest(ctx: WindowContext, settings: Requests['guestInfo'][0]) {
  const guest = guestIfOwned(ctx, settings.id)
  if (!guest) return
  const prior = guestPreferences.get(settings.id)
  if (settings.visible || settings.active) resumeDiscarded(guest)
  if (settings.active && !prior?.active) selectGuest(guest)
  if (settings.caretBrowsing !== prior?.caretBrowsing)
    guest.setCaretBrowsingEnabled(settings.caretBrowsing)
  if (settings.muted !== undefined) updateGuestSound(guest, settings.muted)
  configureExtensionTab(guest, settings)
  if (settings.ticket) tabReady(ctx, settings.ticket, settings.id)
  let automaticVideo = updateWindowPicture(guest, settings)
  if (prior && prior.visible !== settings.visible) {
    const auto = settings.autoPip && ctx.store.data.settings.pictureInPicture
    const handled = documentPictureFocus(guest, settings.visible, auto)
    if (settings.visible) void picture(guest, 'return')
    else if (auto && !handled) automaticVideo ??= picture(guest, 'leave')
  } else if (prior?.autoPip && !settings.autoPip) {
    documentPictureFocus(guest, settings.visible, false)
    void picture(guest, 'return')
  }
  sheetFocus(ctx, guest, settings.active && settings.visible)
  displayFocus(guest, settings.active && settings.visible)
  deviceFocus(guest, settings.active && settings.visible)
  appLinkFocus(guest, settings.active && settings.visible)
  setPreviewVisible(settings.id, settings.visible)
  guestPreferences.set(settings.id, settings)
  if (!hasFloatingVideo()) planControls(guest)
  if (
    settings.visible &&
    settings.active &&
    !settings.peekPage &&
    (!prior?.visible || !prior.active || prior.peekPage)
  )
    scanSearch(guest)
  if (!prior) refreshBlockedPopups(ctx, guest)
  backgroundVisibility(
    guest,
    ctx.options.mode === 'browser' &&
      monitorCPU(ctx.store.data.settings) &&
      !settings.visible &&
      !settings.active &&
      !settings.peekPage,
  )
  return automaticVideo
}

// Chromium supplies the link target for the entire surface, even inside
// a cross-origin frame. Keep the matching pointer in view coordinates.
// Only a visible link needs updates in the shell.
function watchLinkPoint(guest: WebContents, owner: () => WindowContext) {
  const id = guest.id
  const embedded = guest.getType() === 'webview'
  const preload = linkPreloading(
    guest.session,
    () => {
      const ctx = owner()
      const info = guestPreferences.get(id)
      const source = launches.get(guest)
      if (
        !info?.canPreload ||
        !info.active ||
        !info.visible ||
        info.peekPage ||
        !source ||
        ctx.options.mode !== 'browser' ||
        ctx.shieldPages ||
        ctx.commandBarShield !== undefined ||
        ctx.window.isDestroyed() ||
        !ctx.window.isFocused() ||
        guest.isDestroyed() ||
        !ownsPage(ctx, source)
      )
        return
      if (extensionPrivacy(guest.session)?.restricted('networkPredictionEnabled')) return
      const level = ctx.store.data.profiles.find((p) => p.id === source.profileId)?.preloadPages
      if (level !== 'standard' && level !== 'extended') return
      return { level, page: guest.getURL() }
    },
    (origin) => hoveringOrigin(guest, origin),
  )
  let point: Events['linkPoint'] | undefined
  let hovering = false
  let queued: NodeJS.Timeout | undefined
  let last = 0
  function notify() {
    clearTimeout(queued)
    queued = undefined
    if (!hovering || !point || !guestPreferences.get(id)?.visible) return
    last = performance.now()
    send(owner(), 'linkPoint', point)
  }
  function forget() {
    preload.cancel()
    clearTimeout(queued)
    queued = undefined
    point = undefined
    hovering = false
  }
  whenDestroyed(guest, forget)
  whenMainNavigation(guest, ({ isSameDocument, url }) => {
    // The pointer can still cross the same link after replaceState.
    // Cancel speculative work without losing its screen position.
    if (isSameDocument && url === guest.getURL()) preload.cancel()
    else forget()
  })
  whenMoved(guest, forget)
  guest.on('before-input-event', preload.cancel)
  guest.on('update-target-url', (_, url) => {
    hovering = !!webURL(url)
    preload.target(url)
    notify()
  })
  return (input: Electron.MouseInputEvent) => {
    if (input.type === 'mouseLeave') return forget()
    if (input.type !== 'mouseMove') return preload.cancel()
    preload.move()
    // Crossing directly into a webview can skip pointerout in the shell.
    // Report the crossing once, without waiting for a link under the pointer.
    if (embedded && !point && guestPreferences.get(id)?.visible)
      send(owner(), 'webviewEntered', undefined)
    point = { id, x: input.x, y: input.y }
    if (!hovering || queued) return
    const delay = last + 16 - performance.now()
    if (delay > 0) queued = setTimeout(notify, delay)
    else notify()
  }
}

function bindInput(ctx: WindowContext, guest: WebContents) {
  whenMoved(guest, (next) => {
    ctx = next
  })
  const linkPoint = watchLinkPoint(guest, () => ctx)
  const dismissed = new Set<Electron.MouseInputEvent['button']>()
  guest.on('before-mouse-event', (event, input) => {
    dismissExtensionPopup(ctx.window, event, input)
    // The native surface can still be the hit target for the first frame
    // of a Command Bar. Consume the pair even if dismissal wins the race
    // with mouseUp. Do this before recording a link or download gesture.
    if (input.type === 'mouseUp' && dismissed.delete(input.button)) {
      event.preventDefault()
      return
    }
    if (input.type === 'mouseDown') {
      dismissed.delete(input.button)
      if (!event.defaultPrevented && ctx.commandBarShield !== undefined && !sheetActive(ctx)) {
        event.preventDefault()
        dismissed.add(input.button)
        send(ctx, 'dismissCommandBar', ctx.commandBarShield)
        return
      }
    }
    if (!event.defaultPrevented) linkPoint(input)
  })
  handleWindowDrag(ctx, guest)
  const { dispatch, release } = pageShortcuts(ctx, guest, () => guestPreferences.get(guest.id))
  // An embedded Chromium surface can still receive an event for the last
  // compositor frame just as a popover opens. Never send that click through.
  guest.on('before-mouse-event', (event, input) => {
    if ((ctx.shieldPages || sheetActive(ctx)) && input.type !== 'mouseLeave') event.preventDefault()
    else if (!event.defaultPrevented && input.type === 'mouseDown') {
      if (input.button === 'left') noteDownloadGesture(guest)
      if (input.button === 'left' || input.button === 'middle') popupGesture(guest, 'click')
    }
  })
  guest.on('before-input-event', (event, input: Input) => {
    dismissExtensionPopup(ctx.window, event, input)
    if (sheetActive(ctx)) {
      event.preventDefault()
      if (input.type === 'keyDown' && input.key === 'Escape') cancelSheet(ctx)
      return
    }
    if (input.type === 'keyUp') {
      if (['Control', 'Meta', 'Shift', 'Alt'].includes(input.key)) {
        release(input.key)
        send(ctx, 'shortcutRelease', input.key)
      }
      return
    }
    if (input.type !== 'keyDown' || input.isComposing) return
    if (
      !input.isAutoRepeat &&
      !ctx.shieldPages &&
      !event.defaultPrevented &&
      !['Control', 'Meta', 'Shift', 'Alt'].includes(input.key)
    )
      downloadInteraction(guest)
    if (input.key === 'Escape' && ctx.state.menu?.switching) {
      event.preventDefault()
      send(ctx, 'cancelSwitcher', undefined)
      return
    }
    if (['Meta', 'Control', 'Alt', 'Shift'].includes(input.key) && !input.isAutoRepeat)
      send(ctx, 'shortcutPress', input.key)
    const key = keyStroke(input, mac, ctx.store.data.settings.shortcuts)
    guest.setIgnoreMenuShortcuts(false)
    const cmd = key === 'Escape' ? 'escape' : bindingFor(key, ctx.store.data.settings.shortcuts, mac)
    if (cmd === 'findReplace') return
    if (cmd === 'hideArc' || cmd === 'hideOthers' || cmd === 'minimize') {
      event.preventDefault()
      if (!input.isAutoRepeat) windowAction(ctx, cmd)
      return
    }
    if (cmd) return dispatch(event, input, key, cmd)
    if (
      !ctx.shieldPages &&
      guestPreferences.get(guest.id)?.active &&
      handleExtensionKey(ctx, event, input, key)
    )
      return
    if (
      key === 'F7' &&
      !input.meta &&
      !ctx.shieldPages &&
      !event.defaultPrevented &&
      guestPreferences.get(guest.id)?.active
    ) {
      event.preventDefault()
      if (!input.isAutoRepeat) void toggleCaretBrowsing(ctx, guest).catch(() => {})
      return
    }
    // Unclaimed Undo and Redo go to this window's sidebar history. Native
    // editors and web apps get first refusal inside the focused document.
    if (key === 'Mod+Z' || key === 'Mod+Shift+Z')
      return dispatch(event, input, key, input.shift ? 'redo' : 'undo')
    if (mac && !input.isAutoRepeat && key === 'Mod+Q') {
      event.preventDefault()
      app.quit()
    }
    if (
      !input.isAutoRepeat &&
      !ctx.shieldPages &&
      !event.defaultPrevented &&
      !['Control', 'Meta', 'Shift', 'Alt', 'Escape'].includes(input.key)
    )
      popupGesture(guest)
  })
}

function handleNewWindow(ctx: WindowContext, guest: WebContents) {
  const takeChildLink = watchChildLinks(guest)
  whenMoved(guest, (next) => {
    ctx = next
  })
  watchPopups(ctx, guest)
  const picture = watchDocumentPicture(guest, () => !!guestPreferences.get(guest.id)?.visible)
  guest.setWindowOpenHandler((details) => {
    const { url, disposition, features, postBody } = details
    const candidate = takeChildLink(url)
    const gesture = takePopupGesture(guest)
    const activated = !!gesture || !!(candidate?.menu && !postBody && !features)
    const hint = activated && !postBody ? candidate : undefined
    const source = launches.get(guest)
    if (url !== 'about:blank' && !webURL(url)) {
      if (source && !postBody)
        openAppLink(
          guest,
          source.profileId,
          url,
          false,
          disposition === 'background-tab' ? 'background' : 'foreground',
        )
      return { action: 'deny' }
    }
    const pref = guestPreferences.get(guest.id)
    const peek = pref?.pinned && pref.peek
    const popup = features && disposition === 'new-window'
    const profile = source && ctx.shared.data.profiles.find((p) => p.id === source.profileId)
    const site = webURL(guest.getURL())?.origin
    const grant = extensionBlock(guest.session, site, 'popups') ? 'deny' : popupRule(profile, site)
    const floating = picture(details)
    // An automatic call has its own single-use media permission. An
    // explicit site restriction on separate windows still takes precedence.
    if (floating) return grant === 'deny' ? { action: 'deny' } : floating
    if (grant !== 'allow' && (!activated || (popup && grant === 'deny'))) {
      if (site && source) recordPopup(ctx, guest, site, details)
      return { action: 'deny' }
    }
    const requested = pref?.visible && hint?.where
    // A subframe has no shell preload. A real Shift-click there reaches
    // us as Chromium's own new-window navigation, with the correct frame
    // referrer and sandbox policy already applied.
    const shifted =
      gesture === 'click' && disposition === 'new-window' && !popup && pref?.shiftPeek && !pref.peekPage
    const childPeek = (peek || (shifted && url !== 'about:blank' && !postBody)) && pref?.visible
    const where =
      requested || (disposition === 'background-tab' ? 'background' : childPeek ? 'peek' : 'foreground')
    // A trusted link click (including the context menu) authorizes its
    // exact address. Never replay a form, popup or rewritten request in
    // another session. Decide before Chromium starts the child request.
    const routeLink =
      ctx.options.mode === 'browser' && requested === 'background' && !popup && !!webURL(url)
    if (routeLink && source) {
      const route = routedSpace(ctx.shared.data, url, ctx.state.spaceId)
      if (route && route.profileId !== source.profileId) {
        send(ctx, 'link', {
          id: guest.id,
          where: 'background',
          url,
          backgroundRoute: { spaceId: route.id, profileId: route.profileId },
        })
        return { action: 'deny' }
      }
    }
    // A window link gets its own trusted shell. Only reuse the Chromium
    // request when that shell can own the same non-private session.
    const background = where === 'background' && hint?.menu ? littleTabTarget(ctx) : undefined
    const separate = where === 'little' || where === 'window' || (!!background && !background.target)
    const space =
      background?.space ??
      (separate && source
        ? littleSpace(ctx.shared.data, ctx.littleTarget ?? ctx.state.spaceId, source.profileId)
        : undefined)
    const open = ctx.openPageWindow
    if (
      (separate || background) &&
      (!nativeEnabled(ctx) ||
        !open ||
        !space ||
        !profile ||
        !source ||
        (where !== 'little' && space.profileId !== source.profileId) ||
        profileSession(ctx, source.profileId) !== guest.session ||
        popup)
    ) {
      send(ctx, 'link', { id: guest.id, url, where })
      return { action: 'deny' }
    }
    // A site may request a specific popup size. A pinned page with Peek
    // enabled still presents the original popup inside the card.
    if (
      nativeEnabled(ctx) &&
      source &&
      (!popup || (childPeek && where === 'peek')) &&
      (!peek || childPeek) &&
      (ctx.options.mode !== 'little' || separate || background)
    ) {
      const { profileId } = source
      const prefs = nativePreferences(ctx, url, guest.session, profileId)
      const queuedFrom = where === 'background' && !separate ? guest : undefined
      if (queuedFrom) prefs.additionalArguments?.push('--arc-background-tab')
      return {
        action: 'allow',
        outlivesOpener: true,
        overrideBrowserWindowOptions: { webPreferences: prefs },
        createWindow: (options) => {
          // The original WebContents preserves Chromium's WindowProxy,
          // referrer, form body, named targets and noopener decision.
          const child = (options as { webContents: WebContents }).webContents
          const launch = { profileId, pageId: uid(), url }
          const target =
            background?.target ??
            (separate && space && open
              ? open({
                  mode: where === 'little' ? 'little' : 'browser',
                  profileId,
                  url,
                  spaceId: space.id,
                })
              : ctx)
          if (separate) {
            target.initialChildId = launch.pageId
            if (target.state.little) target.state.little.id = launch.pageId
          }
          const native = adoptNativeChild(target, child, prefs, queuedFrom)
          stageChild(target, launch, native, where === 'peek' ? source : undefined)
          launches.set(child, launch)
          if (!separate)
            send(target, 'link', {
              ...(background ? { spaceId: background.space.id } : { id: guest.id }),
              url,
              childPageId: launch.pageId,
              childProfileId: profileId,
              ...(routeLink && { backgroundRoute: 'link' as const }),
              where,
              ...(where === 'peek' && hint?.rect && { rect: hint.rect }),
            })
          if (!separate && target === ctx && where !== 'peek') openingPane(child, guest)
          bindPage(target, child, launch, true)()
          createdNavigationTarget(guest, child, url)
          return child
        },
      }
    }
    // Keep an independent host for standalone popups and windows without a sidebar.
    if (url === 'about:blank' || postBody || popup) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...popupFrame(
            features,
            screen.getDisplayMatching(ctx.window.getBounds()).workArea,
            mac ? 32 : 36,
          ),
          parent: ctx.window,
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: false,
            session: guest.session,
            autoplayPolicy: 'document-user-activation-required',
            ...documentDefaults(
              source && ctx.store.data.profiles.find((p) => p.id === source.profileId),
            ),
            preload: undefined,
          },
        },
      }
    }
    send(ctx, 'link', {
      id: guest.id,
      url,
      where: disposition === 'background-tab' ? 'background' : peek ? 'peek' : 'foreground',
    })
    return { action: 'deny' }
  })
  guest.on('did-create-window', (popup) => {
    popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    popup.webContents.on('will-navigate', (event, href) => {
      if (!webURL(href)) event.preventDefault()
    })
  })
}

const pending = new WeakMap<WindowContext, Map<string, Launch>>()

// A short link may have redirected to a one-time sign-in challenge.
// On a Profile change, go back to the address the user opened until
// they leave the initial history entry.
export function littleAddress(ctx: WindowContext, guest: WebContents, pageId: string) {
  const launch = launches.get(guest)
  if (
    !launch ||
    launch.pageId !== pageId ||
    launch.profileId !== ctx.options.profileId ||
    !webURL(launch.url) ||
    ctx.options.mode !== 'little'
  )
    return
  return guest.navigationHistory.getActiveIndex() <= 0 ? launch.url : guest.getURL()
}

// Limit scripting to guests that were admitted by this specific window.
export function liveDocuments(ctx: WindowContext) {
  const mapped = new Map<
    string,
    { guest: WebContents; active: boolean; loading: boolean; title: string }
  >()
  for (const entry of guestPreferences.values()) {
    const guest = webContents.fromId(entry.id)
    if (!guest || hostOfGuest(guest) !== ctx.window.webContents) continue
    const page = launches.get(guest)
    if (page && !localFile(page.url))
      mapped.set(page.pageId, {
        guest,
        active: entry.active && entry.visible,
        loading: guest.isLoadingMainFrame(),
        title: guest.getTitle(),
      })
  }
  return mapped
}

export async function prepareGuest(ctx: WindowContext, launch: Launch) {
  if (!documentURL(launch.url)) throw Error('Unsupported URL')
  const file = localFile(launch.url)
  const session = file
    ? documentSession(ctx, launch.profileId, launch.url)
    : profileSession(ctx, launch.profileId)
  if (!file) await installed(session)
  const extension = extensionDocumentId(launch.url)
  if (
    extension &&
    (!['browser', 'blank'].includes(ctx.options.mode) || !extensionDocumentURL(session, launch.url))
  )
    throw Error('This extension is unavailable in this Profile.')
  if (!reserveDiscard(ctx, launch, session)) return null
  const slot = await reservePage(ctx, launch)
  if (!slot) return null
  if ('native' in slot && slot.native) return { source: '', ...slot }
  if (nativeEnabled(ctx)) {
    if (!ownsPage(ctx, launch) || ctx.window.isDestroyed()) return null
    const prefs = nativePreferences(ctx, launch.url, session, launch.profileId)
    const native = nativeView(ctx, prefs, (guest) => {
      launches.set(guest, launch)
      return bindPage(ctx, guest, launch)
    })
    return { source: '', resumed: slot.resumed, native }
  }
  const map = pending.get(ctx) ?? new Map<string, Launch>()
  pending.set(ctx, map)
  // This one-use identifier is consumed before Electron loads anything.
  const source = 'about:blank#' + crypto.randomUUID()
  map.set(source, launch)
  setTimeout(() => map.delete(source), 30000).unref()
  return { source, resumed: slot.resumed }
}

// A hovered link can belong to a different pane than the one taking
// keyboard input. Send only changes to the three modifier flags.
function previewKeys(ctx: WindowContext) {
  let last = { primary: false, option: false, shift: false, commandOnly: false }
  const change = (primary: boolean, option: boolean, shift: boolean, commandOnly = false) => {
    if (
      last.primary === primary &&
      last.option === option &&
      last.shift === shift &&
      last.commandOnly === commandOnly
    )
      return
    last = { primary, option, shift, commandOnly }
    send(ctx, 'linkKeys', last)
  }
  ctx.window.on('blur', () => change(false, false, false))
  return change
}

const observers = new WeakMap<WindowContext, ReturnType<typeof previewKeys>>()
function observeKeys(ctx: WindowContext, target: WebContents) {
  whenMoved(target, (next) => {
    ctx = next
  })
  const change = (primary: boolean, option: boolean, shift: boolean, commandOnly: boolean) =>
    observers.get(ctx)?.(primary, option, shift, commandOnly)
  target.on('before-input-event', (_, input) => {
    const down = input.type === 'keyDown'
    change(
      input.key === 'Meta' || input.key === 'Control' ? down : input.meta || input.control,
      input.key === 'Alt' ? down : input.alt,
      input.key === 'Shift' ? down : input.shift,
      mac && (input.key === 'Meta' ? down : input.meta) && !input.control && !input.alt && !input.shift,
    )
  })
  target.on('before-mouse-event', (_, input) => {
    // Electron 45 omits the modifier list on mouse reports. An absent
    // list does not mean the user let go of every key during this move.
    if (input.type !== 'mouseMove' || !input.modifiers) return
    const keys = input.modifiers
    change(
      keys.includes('meta') ||
        keys.includes('control') ||
        keys.includes('command') ||
        keys.includes('ctrl') ||
        keys.includes('cmd'),
      keys.includes('alt'),
      keys.includes('shift'),
      mac &&
        (keys.includes('meta') || keys.includes('command') || keys.includes('cmd')) &&
        !keys.some((key) => key === 'control' || key === 'ctrl' || key === 'alt' || key === 'shift'),
    )
  })
  if (target === ctx.window.webContents) return
  target.ipc.on('arc:pointer-keys', (event, meta, ctrl, alt, shift) => {
    if (
      event.senderFrame !== target.mainFrame ||
      !guestPreferences.get(target.id)?.visible ||
      ![meta, ctrl, alt, shift].every((v) => typeof v === 'boolean')
    )
      return
    change(meta || ctrl, alt, shift, mac && meta && !ctrl && !alt && !shift)
  })
}

export function allowGuests(ctx: WindowContext) {
  const shell = ctx.window.webContents
  shell.on('before-mouse-event', (event, input) => {
    dismissExtensionPopup(ctx.window, event, input)
  })
  observers.set(ctx, previewKeys(ctx))
  observeKeys(ctx, shell)
  shell.on('before-input-event', (event, input) => {
    dismissExtensionPopup(ctx.window, event, input)
    if (input.type === 'keyDown' && (input.meta || input.control || input.alt) && !sheetActive(ctx))
      handleExtensionKey(ctx, event, input, keyStroke(input, mac, ctx.store.data.settings.shortcuts))
  })
  // Cocoa sends some key equivalents to the outer RenderWidget even
  // while a guest owns the first responder. Keep them on the same
  // page-key path as events delivered directly to that guest.
  if (mac)
    shell.on('before-input-event', (event, input) => {
      const code = shortcutCode(input)
      if (
        ctx.shieldPages ||
        input.isComposing ||
        input.control ||
        input.alt ||
        !input.meta ||
        (code !== 'ArrowLeft' && code !== 'ArrowRight' && code !== 'KeyZ') ||
        (input.type !== 'keyDown' && input.type !== 'keyUp')
      )
        return
      const target = webContents.getFocusedWebContents()
      if (!target || hostOfGuest(target) !== shell) return
      const info = guestPreferences.get(target.id)
      if (!info?.active || !info.visible) return
      event.preventDefault()
      const modifiers: NonNullable<Electron.KeyboardInputEvent['modifiers']> = ['meta']
      if (input.shift) modifiers.push('shift')
      if (input.isAutoRepeat) modifiers.push('isautorepeat')
      target.sendInputEvent({
        type: input.type,
        keyCode: code === 'KeyZ' ? 'Z' : code === 'ArrowLeft' ? 'Left' : 'Right',
        modifiers,
      })
    })
  // A mouse's history buttons belong to the active document. At the
  // first entry, leave the tab open even if it has a live opener.
  ctx.window.on('app-command', (event, command) => {
    if (command !== 'browser-backward' && command !== 'browser-forward') return
    event.preventDefault()
    if (ctx.shieldPages || ctx.commandBarShield !== undefined || sheetActive(ctx)) return
    for (const entry of guestPreferences.values()) {
      if (!entry.active || !entry.visible) continue
      const guest = webContents.fromId(entry.id)
      if (!guest || hostOfGuest(guest) !== shell) continue
      stepPageHistory(guest, command === 'browser-backward' ? 'back' : 'forward')
      return
    }
  })
  shell.on('will-attach-webview', (event, prefs, params) => {
    const launch = pending.get(ctx)?.get(params.src)
    if (
      !launch ||
      !ownsPage(ctx, launch) ||
      !ctx.store.data.profiles.some((p) => p.id === launch.profileId)
    )
      return event.preventDefault()
    const privateWindow = ctx.options.mode === 'incognito'
    const file = filePartition(launch.url, launch.profileId, privateWindow)
    if ((file ?? partition(launch.profileId, privateWindow)) !== params.partition)
      return event.preventDefault()
    pending.get(ctx)?.delete(params.src)
    const session = file
      ? documentSession(ctx, launch.profileId, launch.url)
      : profileSession(ctx, launch.profileId)
    // Creation happens synchronously, attachment can finish out of order
    // when loading several panes. Pair by WebContents, never by URL/order.
    const pair = (_: Electron.Event, guest: WebContents) => {
      if (hostOfGuest(guest) === shell && guest.session === session) launches.set(guest, launch)
    }
    app.once('web-contents-created', pair)
    queueMicrotask(() => app.off('web-contents-created', pair))
    // Leave the initial document uncommitted until the host pairs this
    // exact guest with its page ID. Even loading about:blank consumes the
    // one opportunity to call Chromium's navigationHistory.restore().
    params.src = ''
    Object.assign(prefs, pagePreferences(ctx, launch.url, launch.profileId, session))
  })
  shell.on('did-attach-webview', (_, guest) => {
    const launch = launches.get(guest)
    if (!launch || !ownsPage(ctx, launch)) return
    bindPage(ctx, guest, launch)()
  })
}
function pageFontSettings(ctx: WindowContext, profileId: string, session: Electron.Session) {
  const base = ctx.store.data.profiles.find((p) => p.id === profileId)?.pageFonts
  return extensionFonts(session)?.apply(base) ?? base
}
function pagePreferences(
  ctx: WindowContext,
  url: string,
  profileId: string,
  session: Electron.Session,
): Electron.WebPreferences {
  const file = localFile(url)
  return {
    ...webFontPreferences(pageFontSettings(ctx, profileId, session), mac),
    // Electron permits audible autoplay by default. Let Blink enforce
    // the desktop browser policy for ordinary documents and their frames.
    ...(!file &&
      !extensionDocumentId(url) && {
        autoplayPolicy: 'document-user-activation-required' as const,
        ...documentDefaults(ctx.store.data.profiles.find((p) => p.id === profileId)),
      }),
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webviewTag: false,
    webSecurity: true,
    sandbox: true,
    contextIsolation: true,
    allowRunningInsecureContent: false,
    plugins: true,
    // Keep the guest and its embedder out of a second, asynchronous
    // AppKit transition. player.ts owns the temporary window change.
    disableHtmlFullscreenWindowResize: mac,
    safeDialogs: true,
    // The session preference can change while this page is open. A
    // per-view veto here would survive turning spell check back on.
    spellcheck: !file,
    preload: join(__dirname, 'guest.cjs'),
    // No blocking request at page start for visitors who have left
    // theme sharing off. Never put an actual color in process arguments.
    additionalArguments:
      !file && ctx.options.mode !== 'incognito' && ctx.store.data.settings.shareTheme === true
        ? ['--arc-site-palette']
        : [],
  }
}
function nativePreferences(
  ctx: WindowContext,
  url: string,
  session: Electron.Session,
  profileId: string,
) {
  const prefs = pagePreferences(ctx, url, profileId, session)
  prefs.session = session
  prefs.additionalArguments = [...(prefs.additionalArguments ?? []), '--arc-native-page']
  if (appKit?.pageFocus) prefs.additionalArguments.push('--arc-native-highlight')
  return prefs
}

function bindPage(ctx: WindowContext, guest: WebContents, launch: Launch, adopted = false) {
  const id = guest.id
  whenMoved(guest, (next) => {
    ctx = next
    guestPreferences.delete(id)
  })
  const file = localFile(launch.url)
  const extension = extensionDocumentId(launch.url)
  attachDiscard(launch, guest)
  if (!file && !extension) bindScriptFonts(guest, pageFontSettings(ctx, launch.profileId, guest.session))
  if (!file) trackGuest(ctx, guest, launch.pageId, launch.profileId)
  observeKeys(ctx, guest)
  watchBluetooth(guest)
  bindInput(ctx, guest)
  if (file) {
    trackOfflinePage(guest)
    guest.setWindowOpenHandler(() => ({ action: 'deny' }))
  } else {
    // The guest may have changed windows since the notification was
    // displayed. Only the current owner of this live document can select it.
    guest.ipc.on('arc:notification-click', (event) => {
      if (
        guest.isDestroyed() ||
        event.senderFrame !== guest.mainFrame ||
        ctx.window.isDestroyed() ||
        !ownsPage(ctx, launch)
      )
        return
      const origin = secureWebOrigin(guest.getURL())
      if (!origin || secureWebOrigin(guest.mainFrame.url) !== origin) return
      const profile = ctx.shared.data.profiles.find((p) => p.id === launch.profileId)
      if (
        !profile ||
        extensionBlock(guest.session, origin, 'notifications') ||
        !checkSiteGrants(profile, origin, ['notifications']).allowed
      )
        return
      const win = ctx.window
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      popupGesture(guest, 'notification')
      send(ctx, 'notificationClicked', guest.id)
    })
    whenMainCommit(guest, (url) => {
      updateGuestSound(guest)
      if (ctx.options.mode !== 'incognito') notePermissionVisit(ctx.store, launch.profileId, url)
    })
    guest.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument && !event.initiator) downloadInteraction(guest)
    })
    watchAppLinks(guest, launch.profileId)
    if (!extension && ctx.options.mode === 'browser') watchSearch(guest, launch.profileId)
    handleNewWindow(ctx, guest)
  }
  // Trackpad pinch changes only the visual viewport of the document.
  // Leave the browser frame at 1× and keep host-level page zoom separate.
  if (nativeEnabled(ctx))
    guest.on('dom-ready', () => {
      void allowPinch(guest).catch(() => {})
    })
  watchPageMedia(guest)
  watchPlayer(ctx, guest)
  watchVideoPicture(guest)
  guest.on('will-navigate', (event, url) => {
    if (file) {
      if (localFile(url)?.url !== file.url) event.preventDefault()
      return
    }
    if (extension) {
      if (extensionPage(extension, URL.parse(url))) return
      event.preventDefault()
      if (webURL(url) && guestPreferences.get(id)?.visible)
        send(ctx, 'link', { where: 'foreground', url, id })
      return
    }
    if (webURL(url)) return
    event.preventDefault()
    if (!event.initiator || event.initiator === guest.mainFrame)
      openAppLink(guest, launch.profileId, url)
  })
  guest.on('will-redirect', (event, url, _inPlace, main) => {
    if (main && (extension ? !extensionPage(extension, URL.parse(url)) : file || !webURL(url)))
      event.preventDefault()
  })
  whenDestroyed(guest, () => guestPreferences.delete(id))
  const fill =
    !file && ctx.options.mode !== 'incognito'
      ? trackField(ctx, guest, launch.profileId, () => {
          const info = guestPreferences.get(id)
          return ctx.options.mode === 'browser' && !!info?.visible && ownsPage(ctx, launch)
        })
      : undefined
  guest.on('context-menu', (_, params) => {
    const parent = backToReferrer(ctx.store.data, launch.pageId, ctx.state.spaceId)
    pageMenu(
      ctx,
      guest,
      params,
      !!parent || ctx.options.mode === 'little',
      fill?.(params),
      guestPreferences.get(id)?.peekPage,
    )
  })
  watchDocument(ctx, guest, launch.pageId)
  watchResponsiveness(guest)
  watchCertificateFailure(guest)
  watchDisplay(ctx, guest, launch)
  if (!file) {
    watchSubmissions(guest)
    watchSecureConnection(guest, (index) => forgetNavigationEntry(guest, index))
    applyPageFilters(guest, ctx.shared, launch.profileId)
    const activeOwner = () =>
      ctx.state.activePageId === launch.pageId && ownsPage(ctx, launch) ? ctx : undefined
    watchPrompts(guest, launch.pageId, activeOwner)
    if (!extension) {
      const present = signInSheet(guest, launch.pageId, activeOwner)
      watchHttpAuth(guest, present, launch.profileId, activeOwner)
      watchPasskeys(guest, present)
    }
  }
  guest.ipc.on('arc:site-palette', (event) => {
    // A page can read its palette from its very first inline script.
    // Limit the synchronous reply to these CSS properties and this guest.
    let css = ''
    try {
      if (
        ctx.options.mode !== 'incognito' &&
        event.senderFrame === guest.mainFrame &&
        ownsPage(ctx, launch)
      ) {
        const data = ctx.store.data
        const spaceId =
          ctx.options.mode === 'little' ? (ctx.littleTarget ?? ctx.state.spaceId) : ctx.state.spaceId
        const theme = pageTheme(data, launch.pageId, launch.profileId, spaceId)
        if (theme) css = siteThemeCSS(theme, data.settings.appearance, nativeTheme.shouldUseDarkColors)
      }
    } finally {
      event.returnValue = css
    }
  })
  guest.on('audio-state-changed', ({ audible }) => {
    if (ownsPage(ctx, launch)) send(ctx, 'guestAudio', { pageId: launch.pageId, id, audible })
  })
  const handoff = attachPage(ctx, launch, guest)
  // Stop must be able to target this guest even if a server hasn't sent
  // its HTTP headers. The embedder's dom-ready notification is too late.
  send(ctx, 'guestReady', {
    pageId: launch.pageId,
    profileId: launch.profileId,
    id,
    fileURL: documentLocation(ctx, launch.url, launch.profileId),
    ...(launch.discard && { autoDiscardable: autoDiscardable(guest) }),
  })
  if (!file) watchPreview(ctx, guest, launch, !!handoff)
  return () => {
    if (deferNavigation(guest, (override) => startNavigation(ctx, guest, launch, handoff, override)))
      return
    if (!launchExtensionDocument(guest, launch.url))
      startNavigation(ctx, guest, launch, handoff, adopted)
    else if (extension) watchExtensionView(ctx.shared, launch.profileId, extension, guest, 'tab')
  }
}

export async function fetchIcon(ctx: WindowContext, id: number, url: string) {
  const guest = ownedGuest(ctx, id)
  const address = webURL(url)
  if (!address) return null
  try {
    const response = await guest.session.fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000),
    })
    const body = await limitedBody(response, 1024 * 1024)
    if (!body) return null
    // Keep untrusted decoders out of the main process. Do not copy a
    // server-provided media type or parameters into the resulting data URL.
    const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const svg =
      type === 'image/svg+xml' ||
      ((!type || type === 'application/octet-stream') && /\.svg$/i.test(address.pathname))
    return 'data:image/' + (svg ? 'svg+xml' : 'png') + ';base64,' + Buffer.from(body).toString('base64')
  } catch {
    return null
  }
}

// Scroll the current range without changing focus, selection, or the
// clipboard. A tall enclosing paragraph may itself span many screens.
function jumpToSelection(range: Range | undefined) {
  let field = document.activeElement
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    return
  }
  if (!range) return
  const container = range.startContainer
  let element = container instanceof Element ? container : container.parentElement
  const firstLine = () => range.getClientRects()[0]
  if (!firstLine()) {
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    return
  }
  // Bring the first selected line into view, not its whole paragraph.
  // Leave either axis alone if the target already fits on that axis.
  const shift = (start: number, length: number, origin: number, size: number) => {
    const offset = start - origin
    const span = length > size ? 0 : length
    return offset >= 0 && offset + span <= size ? 0 : offset + (span - size) / 2
  }
  // Scroll from the inside out. Measure again after each move because
  // a scroll container can clamp at its limit or snap to a nearer stop.
  while (element && element !== document.scrollingElement) {
    if (
      element instanceof HTMLElement &&
      element.offsetWidth &&
      element.offsetHeight &&
      (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth)
    ) {
      const rect = firstLine()
      if (!rect) return
      const box = element.getBoundingClientRect()
      const sx = box.width / element.offsetWidth,
        sy = box.height / element.offsetHeight
      if (sx && sy) {
        const left =
          shift(rect.left, rect.width, box.left + element.clientLeft * sx, element.clientWidth * sx) / sx
        const top =
          shift(rect.top, rect.height, box.top + element.clientTop * sy, element.clientHeight * sy) / sy
        if (left || top) element.scrollBy({ left, top, behavior: 'instant' })
      }
    }
    const root = element.getRootNode()
    element =
      element.assignedSlot ?? element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }
  const rect = firstLine()
  if (!rect) return
  const viewport = window.visualViewport
  const left = shift(rect.left, rect.width, viewport?.offsetLeft ?? 0, viewport?.width ?? innerWidth)
  const top = shift(rect.top, rect.height, viewport?.offsetTop ?? 0, viewport?.height ?? innerHeight)
  if (left || top) window.scrollBy({ left, top, behavior: 'instant' })
}

// Only function bodies cross into the page. A live Range stays inside
// the same isolated world for the whole command.
function withSelection(action: (range: Range | undefined) => unknown) {
  return { code: '(' + action.toString() + ')((' + pageSelection.toString() + ')())' }
}

export async function operateGuest(
  ctx: WindowContext,
  { id, op, index, expectedURL, playerOrigin, transition }: Requests['guest'][0],
) {
  const guest = ownedGuest(ctx, id)
  const history = guest.navigationHistory
  switch (op) {
    case 'playAfterHandoff':
      if (ctx.window.isFocused() && guestPreferences.get(id)?.active)
        await playAfterHandoff(guest, expectedURL)
      break
    case 'pictureInPicture': {
      const cancel = markPlayerOrigin(guest, playerOrigin)
      if (!(await picture(guest, 'toggle'))) {
        cancel?.()
        send(ctx, 'toast', 'Picture in Picture is unavailable on this page.')
      }
      break
    }
    case 'exitPlayer':
      exitPlayer(ctx, guest)
      break
    case 'back':
    case 'forward':
      if (!stepPageHistory(guest, op) && op === 'back') return 'noBackEntry'
      break
    case 'recoverConnection':
      recoverConnection(ctx, guest, expectedURL)
      break
    case 'reload':
    case 'hardReload': {
      // Chromium has nothing to reload after cancelling its first request
      // before headers. Retry that launch in the same Profile and guest.
      const launch = launches.get(guest)
      if (launch && !hasExtensionDocument(guest) && !documentURL(guest.getURL())) {
        void guest
          .loadURL(launch.url, op === 'hardReload' ? { extraHeaders: 'Cache-Control: no-cache\n' } : {})
          .catch(() => {})
      } else await reloadPage(ctx, guest, op === 'hardReload')
      break
    }
    case 'stop':
      guest.stop()
      break
    case 'history': {
      const entries = history.getAllEntries()
      const active = history.getActiveIndex()
      const profile = launches.get(guest)?.profileId
      const visible = entries.slice(
        Math.max(0, active - menuHistoryLimit),
        active + menuHistoryLimit + 1,
      )
      const icons =
        profile && ctx.options.mode !== 'incognito'
          ? ctx.library.historyIcons(
              profile,
              visible.map((e) => e.url),
            )
          : undefined
      return {
        entries: entries.map(({ title, url }, i) => {
          const icon = Math.abs(i - active) <= menuHistoryLimit ? icons?.get(url) : undefined
          return icon ? { title, url, favicon: icon } : { title, url }
        }),
        index: active,
      }
    }
    case 'restore':
      if (
        index !== undefined &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < history.length() &&
        (expectedURL === undefined || history.getEntryAtIndex(index)?.url === expectedURL)
      ) {
        returningFromWarning(guest, index)
        history.goToIndex(index)
      }
      break
    case 'print':
      guest.print()
      break
    case 'devtools':
    case 'console':
    case 'network':
    case 'inspect':
      await developerTools(guest, op, nativeEnabled(ctx))
      break
    case 'jumpSelection':
      await guest.executeJavaScriptInIsolatedWorld(218, [withSelection(jumpToSelection)])
      break
    case 'selection': {
      const result = await guest.executeJavaScriptInIsolatedWorld(218, [withSelection(quoteSelection)])
      return typeof result === 'string' ? result : ''
    }
    case 'cutSelection':
    case 'pasteSelection':
    case 'copySelection':
    case 'pasteMatch':
    case 'selectAll':
      if (!(await editFromBar(ctx, guest, op, expectedURL)))
        send(ctx, 'toast', 'Reopen Actions on the page you want to edit.')
      break
    case 'openAddress': {
      const launch = launches.get(guest)
      const address = expectedURL && webURL(expectedURL)
      if (expectedURL && address && launch && !localFile(launch.url) && !hasExtensionDocument(guest)) {
        // Return on the selected address refreshes the current entry,
        // including a fragment. Preserve the Command Bar attribution for
        // extensions. A submitted form always gets a fresh GET here.
        if (
          guest.getURL() === expectedURL &&
          !guest.isLoadingMainFrame() &&
          !isSubmittedDocument(guest)
        ) {
          const profile = ctx.store.data.profiles.find((p) => p.id === launch.profileId)
          const cancel = addressIntent(guest, expectedURL, transition)
          if (cancel) guest.once('did-stop-loading', cancel)
          await reloadPage(ctx, guest, !!profile?.ignoreCacheHosts?.includes(address.hostname))
        } else void loadDocument(guest, expectedURL, transition).catch(() => {})
      }
      break
    }
    case 'loadSource': {
      const launch = launches.get(guest)
      const source = expectedURL && sourceURL(expectedURL)
      if (source && launch && !localFile(launch.url) && !hasExtensionDocument(guest))
        void loadDocument(guest, source.href).catch(() => {})
      break
    }
    case 'source':
      openSourceTab(ctx, guest)
      break
    case 'save': {
      const profile = launches.get(guest)?.profileId
      if (profile) await savePage(ctx, guest, profile)
      break
    }
    case 'captureVisible':
      return (await paintedFrame(guest)).toDataURL()
    case 'fullCapture': {
      const dbg = guest.debugger
      if (dbg.isAttached()) throw Error('Close Developer Tools to capture this page.')
      dbg.attach()
      try {
        const { cssContentSize: size } = await dbg.sendCommand('Page.getLayoutMetrics')
        const scale = Math.min(
          1,
          16000 / size.width,
          16000 / size.height,
          Math.sqrt(32_000_000 / (size.width * size.height)),
        )
        const result = await dbg.sendCommand('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: size.width, height: size.height, scale },
        })
        return 'data:image/png;base64,' + result.data
      } finally {
        if (dbg.isAttached()) dbg.detach()
      }
    }
  }
  return undefined
}
