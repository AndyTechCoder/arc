import { takePageLayer } from './nativePage'
import { whenDestroyed, whenMoved } from './windows'
import {
  desktopCapturer,
  webContents,
  type DesktopCapturerSource,
  session,
  ipcMain,
  type WebContents,
  type WebFrameMain,
} from 'electron'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { localFile, localMedia } from '../shared/localFile'
import type { Launch } from './guestInfo'
import type { Requests } from '../shared/bridge'
import { safeLabel, type ShareSource, type Presentation } from '../shared/display'
import { webURL } from '../shared/urls'
import { send, type WindowContext } from './windows'

import {
  watchCasting,
  castStatus,
  stopCast,
  castGrant,
  castAction,
  waitingForCast,
  lostSelection,
} from './cast/sessions'

export type Surface = {
  ctx: WindowContext
  guest: WebContents
  pageId: string
  profileId: string
  selected: boolean
  media?: ReturnType<typeof localMedia>
}
type Target =
  | { kind: 'tab'; tab: Surface; frame: WebFrameMain; url: string; name: string }
  | { kind: 'window' | 'screen'; source: DesktopCapturerSource; name: string }
type Prompt = {
  id: string
  requester: Surface
  frame: WebFrameMain
  origin: string
  audio: boolean
  screens: boolean
  allowSwitch: boolean
  excludeSelf: boolean
  options: Map<string, Target>
  done: (accepted?: boolean) => void
}
type Sharing = {
  // The trusted shell that started the relay owns its ports and tracks.
  // The requesting page and each shared tab can change windows independently.
  shell: WebContents
  id: string
  requester: Surface
  target: Target
  origin: string
  frame: WebFrameMain
  audio: boolean
  allowSwitch: boolean
  excludeSelf: boolean
  linked: boolean
  confirmed?: boolean
  next?: Extract<Target, { kind: 'tab' }>
  timeout?: NodeJS.Timeout
  close: () => void
}
const surfaces = new Map<WebContents, Surface>()
const prompts = new Map<string, Prompt>()
const streams = new Map<string, Sharing>()
const pending = new Map<WebContents, Sharing>()

function redraw(ctx: WindowContext) {
  if (ctx.window.isDestroyed()) return
  const list: Presentation[] = []
  for (const s of streams.values()) {
    const { target, requester } = s
    const own = requester.ctx === ctx
    const showing = target.kind === 'tab' && target.tab.ctx === ctx
    if (!own && !showing) continue
    list.push({
      id: s.id,
      kind: target.kind,
      name: target.name,
      origin: s.origin,
      canSwitch: own && target.kind === 'tab' && s.allowSwitch && s.confirmed && !s.next,
      excludeSelf: s.excludeSelf,
      requestingPage: own ? requester.pageId : undefined,
      sharedPage: showing ? target.tab.pageId : undefined,
    })
  }
  const route = castStatus(ctx)
  if (route) list.push(route)
  send(ctx, 'sharing', list)
}

function announce({ requester, target }: Sharing) {
  redraw(requester.ctx)
  if (target.kind === 'tab' && target.tab.ctx !== requester.ctx) redraw(target.tab.ctx)
}

function deliverable(q: Pick<Prompt, 'requester' | 'frame' | 'origin'>) {
  const { guest, ctx } = q.requester
  return (
    !ctx.window.isDestroyed() &&
    !guest.isDestroyed() &&
    !q.frame.isDestroyed() &&
    !q.frame.detached &&
    guest.mainFrame === q.frame &&
    webURL(q.frame.url)?.origin === q.origin
  )
}

// A file has a private, per-document session. Only an already opened
// recording in the same Profile and library may cross that boundary.
// The caller gets the relay tracks, never the source address or label.
function tabChoice(tab: Surface, requester: Surface) {
  const { guest, media, ctx, profileId } = tab
  if (ctx.window.isDestroyed() || guest.isDestroyed() || requester.guest.isDestroyed()) return
  const url = guest.getURL()
  if (media) {
    if (
      profileId !== requester.profileId ||
      ctx.library !== requester.ctx.library ||
      (ctx.options.mode === 'incognito') !== (requester.ctx.options.mode === 'incognito') ||
      localFile(url)?.url !== media.url ||
      guest.isLoadingMainFrame()
    )
      return
    const file = ctx.library.document(profileId, media.id)
    if (!file || basename(file.path) !== media.title) return
    return { url, name: safeLabel(media.title), media: media.kind }
  }
  if (guest.session !== requester.guest.session) return
  const address = webURL(url)
  if (!address) return
  return { url: address.href, host: address.host, name: safeLabel(guest.getTitle()) || address.host }
}

function valid(target: Target, requester: Surface) {
  if (target.kind !== 'tab') return true
  const { guest } = target.tab
  return (
    tabChoice(target.tab, requester)?.url === target.url &&
    !target.frame.isDestroyed() &&
    !target.frame.detached &&
    guest.mainFrame === target.frame &&
    guest.getURL() === target.url
  )
}

function capture(prompt: Prompt, target: Target, audio: boolean) {
  const { id, requester, origin, frame } = prompt
  const { guest, ctx } = requester
  const shell = ctx.window.webContents
  const loading = setTimeout(() => {
    if (!active.confirmed) close()
  }, 15_000)
  loading.unref()
  function close() {
    if (!streams.delete(id)) return
    clearTimeout(loading)
    clearTimeout(active.timeout)
    if (pending.get(shell) === active) pending.delete(shell)
    guest.off('destroyed', close)
    guest.off('did-navigate', close)
    guest.off('render-process-gone', close)
    shell.off('destroyed', close)
    shell.off('render-process-gone', close)
    if (active.target.kind === 'tab') active.target.tab.guest.off('destroyed', close)
    active.next?.tab.guest.off('destroyed', close)
    if (!shell.isDestroyed()) shell.send('arc:release-display', id)
    if (deliverable(active)) guest.send(active.linked ? 'arc:stop-display' : 'arc:display-denied')
    announce(active)
  }
  const active: Sharing = {
    shell,
    id,
    requester,
    target,
    origin,
    frame,
    audio,
    close,
    linked: false,
    allowSwitch: prompt.allowSwitch,
    excludeSelf: prompt.excludeSelf,
  }
  streams.set(id, active)
  pending.set(shell, active)
  guest.once('destroyed', close)
  guest.once('did-navigate', close)
  guest.once('render-process-gone', close)
  shell.once('destroyed', close)
  shell.once('render-process-gone', close)
  if (target.kind === 'tab') target.tab.guest.once('destroyed', close)
  announce(active)
  shell.send('arc:start-display', { id, audio })
}

export function watchDisplay(
  ctx: WindowContext,
  guest: WebContents,
  { pageId, profileId, url }: Launch,
) {
  const media = localMedia(url)
  if (!media && localFile(url)) return
  const source: Surface = { guest, ctx, pageId, profileId, selected: false, media }
  whenMoved(guest, (next) => {
    const prior = source.ctx
    displayFocus(guest, false)
    for (const active of streams.values()) {
      // Never transfer an unfinished grant. A confirmed session uses
      // the same guest frame, media tracks and original trusted relay.
      if (active.requester === source && (!active.confirmed || active.next)) active.close()
    }
    source.ctx = next
    redraw(prior)
    redraw(next)
  })
  surfaces.set(guest, source)
  whenDestroyed(guest, () => surfaces.delete(guest))
  if (media) {
    // A grant belongs to this playback only, even when reloading the same URL.
    const revoke = () => {
      for (const prompt of prompts.values()) {
        for (const [key, target] of prompt.options) {
          if (target.kind === 'tab' && target.tab === source) prompt.options.delete(key)
        }
      }
      for (const active of streams.values()) {
        if (
          (active.target.kind === 'tab' && active.target.tab === source) ||
          active.next?.tab === source
        )
          active.close()
      }
    }
    guest.on('render-process-gone', revoke)
    guest.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) revoke()
    })
    return
  }
  watchCasting(source)
  guest.ipc.on('arc:request-display', (event, flags: unknown) => {
    if (event.senderFrame !== guest.mainFrame || typeof flags !== 'string' || !/^[01]{5}$/.test(flags))
      return
    requestDisplay(source, flags)
  })
  // Requesting pages may end their own share. They never control a source.
  guest.ipc.on('arc:display', (event, state: unknown) => {
    if (event.senderFrame !== guest.mainFrame || typeof state !== 'boolean') return
    for (const active of streams.values()) {
      if (active.requester !== source || !active.linked) continue
      if (!state) active.close()
      else if (!active.confirmed) {
        active.confirmed = true
        announce(active)
      }
    }
  })
}

export function displayFocus(guest: WebContents, selected: boolean) {
  const surface = surfaces.get(guest)
  if (!surface) return
  surface.selected = selected
  if (!selected) lostSelection(surface)
  if (!selected) for (const q of prompts.values()) if (q.requester === surface) q.done()
}

function current(prompt: Prompt) {
  return prompt.requester.selected && deliverable(prompt) && prompt.requester.ctx.window.isFocused()
}

// Electron's display-capture permission covers both the modern picker and
// legacy desktop constraints. Leave it denied in all site sessions. Only
// the trusted application frame may consume this one-shot source grant.
export function allowDisplayRequests() {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const frame = request.frame
    const shell = frame && !frame.isDestroyed() && webContents.fromFrame(frame)
    const active = shell && pending.get(shell)
    if (!shell || !frame) return callback(null)
    if (frame !== shell.mainFrame) {
      const video = takePageLayer(frame, request)
      return callback(video ? { video } : null)
    }
    if (!active) return castGrant(shell, request, callback)
    pending.delete(shell)
    const { requester, audio } = active
    const target = active.next ?? active.target
    if (
      !request.userGesture ||
      !request.videoRequested ||
      !deliverable(active) ||
      !valid(target, requester) ||
      request.audioRequested !== audio
    ) {
      active.close()
      return callback(null)
    }
    if (target.kind === 'tab') {
      // An occluded webview may only have presented a single frame between
      // becoming visible and starting the track processor. Invalidate it
      // after the source starts so a late listener gets its first picture.
      for (const wait of [120, 520, 1500])
        setTimeout(() => {
          const source = target.tab.guest
          if (
            streams.get(active.id) === active &&
            (active.target === target || active.next === target) &&
            !source.isDestroyed() &&
            source.isBeingCaptured()
          )
            source.invalidate()
        }, wait).unref()
      return callback(
        audio
          ? { video: target.frame, audio: target.frame, enableLocalEcho: true }
          : { video: target.frame },
      )
    }
    callback({ video: target.source })
  })
  ipcMain.on('arc:display-channel', (event, id: string) => {
    const active = streams.get(id)
    if (
      !active ||
      active.linked ||
      !deliverable(active) ||
      active.shell !== event.sender ||
      event.senderFrame !== event.sender.mainFrame ||
      event.ports.length !== 1
    ) {
      for (const port of event.ports) port.close()
      return
    }
    active.linked = true
    active.requester.guest.postMessage('arc:receive-display', active.origin, event.ports)
  })
  ipcMain.on('arc:display-changed', (event, id: string) => {
    const active = streams.get(id)
    if (
      !active?.next ||
      active.target.kind !== 'tab' ||
      active.shell !== event.sender ||
      event.senderFrame !== event.sender.mainFrame
    )
      return
    const old = active.target.tab
    old.guest.off('destroyed', active.close)
    clearTimeout(active.timeout)
    active.target = active.next
    active.next = undefined
    if (old.ctx !== active.requester.ctx) redraw(old.ctx)
    announce(active)
  })
  ipcMain.on('arc:display-ended', (event, id: string) => {
    const active = streams.get(id)
    if (active && active.shell === event.sender && event.senderFrame === event.sender.mainFrame)
      active.close()
  })
}

function requestDisplay(surface: Surface, flags: string) {
  // Only these five presentation hints cross the guest boundary.
  const [audio, excludeSelf, excludeScreen, excludeSwitch, preferCurrent] = Array.from(
    flags,
    (flag) => flag === '1',
  )
  const { guest } = surface
  const frame = guest.mainFrame
  const origin = webURL(frame.url)?.origin
  if (
    !origin ||
    !surface.selected ||
    webURL(guest.getURL())?.origin !== origin ||
    !surface.ctx.window.isFocused() ||
    [...prompts.values()].some((q) => q.requester.ctx === surface.ctx) ||
    [...streams.values()].some((s) => s.requester === surface)
  )
    return guest.send('arc:display-denied')
  const id = randomUUID()
  const options = new Map<string, Target>()
  const tabs: ShareSource[] = []
  // Opaque, one-use choices. Recheck the live tab on approval and handoff.
  for (const [source, tab] of surfaces) {
    if (excludeSelf && source === guest) continue
    const choice = tabChoice(tab, surface)
    if (!choice) continue
    const key = randomUUID()
    const { url, name, host, media } = choice
    options.set(key, { kind: 'tab', tab, frame: source.mainFrame, url, name })
    const item = { id: key, name, host, media, current: source === guest, pageId: tab.pageId }
    if (preferCurrent && item.current) tabs.unshift(item)
    else tabs.push(item)
  }
  const cancel = () => prompt.done()
  const onNavigate = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  }
  const timer = setTimeout(cancel, 90_000)
  timer.unref()
  const prompt: Prompt = {
    id,
    requester: surface,
    frame,
    origin,
    audio,
    screens: !excludeScreen,
    allowSwitch: !excludeSwitch,
    excludeSelf,
    options,
    done: (accepted = false) => {
      if (!prompts.delete(id)) return
      clearTimeout(timer)
      guest.off('did-start-navigation', onNavigate)
      guest.off('destroyed', cancel)
      guest.off('render-process-gone', cancel)
      if (!surface.ctx.window.isDestroyed()) send(surface.ctx, 'displayDismiss', id)
      if (!accepted && deliverable(prompt)) guest.send('arc:display-denied')
    },
  }
  prompts.set(id, prompt)
  guest.on('did-start-navigation', onNavigate)
  guest.once('destroyed', cancel)
  guest.once('render-process-gone', cancel)
  send(surface.ctx, 'displayRequest', {
    id,
    guestId: guest.id,
    origin,
    audio: prompt.audio,
    screens: prompt.screens,
    tabs,
  })
}

export async function shareSources(ctx: WindowContext, { id, type }: Requests['shareSources'][0]) {
  const prompt = prompts.get(id)
  if (
    !prompt ||
    ctx !== prompt.requester.ctx ||
    !current(prompt) ||
    (type !== 'screen' && type !== 'window') ||
    (type === 'screen' && !prompt.screens)
  )
    return []
  // Only enumerate after the user chooses Window or Entire Screen. The
  // preview images live in the trusted picker and never enter site IPC.
  const found = await desktopCapturer.getSources({
    types: [type],
    thumbnailSize: { width: 304, height: 190 },
    fetchWindowIcons: false,
  })
  if (!current(prompt) || prompts.get(id) !== prompt) return []
  for (const [key, old] of prompt.options) if (old.kind === type) prompt.options.delete(key)
  const choices: ShareSource[] = []
  for (const source of found) {
    const key = randomUUID()
    const name =
      safeLabel(source.name) || (type === 'screen' ? 'Screen ' : 'Window ') + (choices.length + 1)
    prompt.options.set(key, { kind: type, name, source })
    choices.push({
      id: key,
      name,
      image: source.thumbnail.isEmpty() ? undefined : source.thumbnail.toDataURL(),
    })
  }
  return choices
}

export function chooseDisplay(ctx: WindowContext, { id, source, audio }: Requests['chooseDisplay'][0]) {
  const q = prompts.get(id)
  if (!q || q.requester.ctx !== ctx) return
  const target = source && q.options.get(source)
  if (
    !target ||
    !current(q) ||
    !valid(target, q.requester) ||
    pending.has(ctx.window.webContents) ||
    waitingForCast(ctx.window.webContents)
  )
    return q.done()
  q.done(true)
  capture(q, target, target.kind === 'tab' && audio === true && q.audio)
}

// This is a second explicit grant from the browser's own sidebar. Never
// switch on tab focus alone, or on a request from the site being shared.
export function switchDisplay(
  ctx: WindowContext,
  { id, guestId, pageId, url }: Requests['switchDisplay'][0],
) {
  const active = streams.get(id)
  if (
    !active?.confirmed ||
    !active.allowSwitch ||
    active.next ||
    active.requester.ctx !== ctx ||
    active.target.kind !== 'tab' ||
    !ctx.window.isFocused() ||
    !deliverable(active) ||
    active.shell.isDestroyed() ||
    pending.has(active.shell) ||
    waitingForCast(active.shell)
  )
    return false
  const guest = webContents.fromId(guestId)
  const tab = guest && surfaces.get(guest)
  const choice = tab && tabChoice(tab, active.requester)
  if (
    !choice ||
    !guest ||
    guest.isDestroyed() ||
    !tab ||
    tab.ctx !== ctx ||
    tab.pageId !== pageId ||
    tab === active.target.tab ||
    (active.excludeSelf && tab === active.requester) ||
    choice.url !== (tab.media ? url : webURL(url)?.href) ||
    guest.getURL() !== choice.url
  )
    return false
  active.next = {
    kind: 'tab',
    tab,
    frame: guest.mainFrame,
    url: choice.url,
    name: choice.name,
  }
  guest.once('destroyed', active.close)
  active.timeout = setTimeout(active.close, 15_000)
  active.timeout.unref()
  pending.set(active.shell, active)
  announce(active)
  active.shell.send('arc:start-display', { id, audio: active.audio })
  return true
}

export function cast(ctx: WindowContext, action: Requests['cast'][0]) {
  const guest =
    action?.op === 'open' && Number.isSafeInteger(action.guestId)
      ? webContents.fromId(action.guestId)
      : undefined
  return castAction(
    ctx,
    action,
    guest ? surfaces.get(guest) : undefined,
    pending.has(ctx.window.webContents),
    () => redraw(ctx),
  )
}

export function stopDisplay(ctx: WindowContext, id: string) {
  stopCast(ctx, id)
  const active = streams.get(id)
  if (
    !active ||
    (ctx !== active.requester.ctx && (active.target.kind !== 'tab' || ctx !== active.target.tab.ctx))
  )
    return
  active.close()
}
