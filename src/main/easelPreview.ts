import { WebContentsView } from 'electron'
import { previewTarget, type PreviewBox, type PreviewRequest } from '../shared/easelEmbed'
import { webURL } from '../shared/urls'
import { permissionDefault } from '../shared/permissions'
import { closingControls, focusChild } from './desktopFrame'
import { easelPreferences, isolatedSession, release } from './easelSession'
import { send, type WindowContext } from './windows'

interface Preview {
  token: string
  close(): void
  place(box?: PreviewBox): void
  reload(): void
}

const previews = new WeakMap<WindowContext, Preview>()

// This surface belongs to the editor, never to the browser's page pool.
// Only the chrome can start it and the URL must still match the local
// object. Revalidate at every handoff, including asynchronous loads.
export function easelPreview(ctx: WindowContext, action: PreviewRequest): string | undefined {
  const { window, options, store } = ctx
  if (window.isDestroyed() || options.mode !== 'browser') return
  const previous = previews.get(ctx)
  if (action.op !== 'open') {
    if (!previous || previous.token !== action.token) return
    if (action.op === 'close') previous.close()
    if (action.op === 'reload') previous.reload()
    if (action.op === 'place') previous.place(action.box)
    return
  }
  const { doc, item, target } = action
  const board = store.data.docs[doc]
  if (board?.type !== 'easel' || !target || target.length > 8192) return
  const object = board.objects.find((o) => o.id === item)
  const origin = webURL(target)?.origin
  if (!origin || !object || previewTarget(object) !== target) return
  const siteOrigin = origin
  previous?.close()
  const token = crypto.randomUUID()
  const partition = isolatedSession(ctx, board.profileId)
  const view = new WebContentsView({ webPreferences: easelPreferences(partition) })
  view.setBorderRadius(8)
  view.setVisible(false)
  const wc = view.webContents
  const chrome = window.webContents
  const profile = board.profileId
  const video = object.embed?.type === 'video'
  let closed = false,
    ready = false,
    placed = false
  let navigation = 0,
    lastPress = 0
  let timeout: NodeJS.Timeout | undefined

  function valid() {
    if (
      closed ||
      wc.isDestroyed() ||
      window.isDestroyed() ||
      chrome.isDestroyed() ||
      closingControls(chrome)
    )
      return false
    const board = store.data.docs[doc]
    if (board?.type !== 'easel' || board.profileId !== profile) return false
    const source = board.objects.find((o) => o.id === item)
    return !!source && previewTarget(source) === target
  }
  function finish(state: 'failed' | 'closed') {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    previews.delete(ctx)
    window.off('closed', close)
    chrome.off('destroyed', close)
    chrome.off('render-process-gone', close)
    chrome.off('did-start-navigation', close)
    if (!window.isDestroyed()) {
      if (!wc.isDestroyed() && wc.isFocused()) focusChild(window, chrome)
      window.contentView.removeChildView(view)
      if (!chrome.isDestroyed()) send(ctx, 'previewState', { token, state })
    }
    if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
  }
  function close() {
    finish('closed')
  }
  function fail() {
    finish('failed')
  }
  function update() {
    if (!valid()) return close()
    const visible = ready && placed
    if (!visible && wc.isFocused()) focusChild(window, chrome)
    const profileData = store.data.profiles.find((p) => p.id === profile)
    const site = profileData?.sites[siteOrigin]
    const rule = site?.permissions?.sound ?? permissionDefault('sound', profileData?.blockedPermissions)
    wc.setAudioMuted(!visible || !!site?.muted || rule === 'deny')
    view.setVisible(visible)
  }
  function place(box?: PreviewBox) {
    if (!valid()) return close()
    const size = window.getContentBounds()
    const zoom = chrome.getZoomFactor()
    placed = false
    if (box && [box.x, box.y, box.width, box.height].every((n) => Number.isFinite(n) && n >= 0)) {
      const x = Math.round(box.x * zoom),
        y = Math.round(box.y * zoom)
      const width = Math.round((box.x + box.width) * zoom) - x,
        height = Math.round((box.y + box.height) * zoom) - y
      if (width >= 32 && height >= 32 && x + width <= size.width && y + height <= size.height) {
        view.setBounds({ x, y, width, height })
        placed = true
      }
    }
    update()
  }
  function reload() {
    if (!valid()) return close()
    ready = false
    update()
    lastPress = 0
    const version = ++navigation
    clearTimeout(timeout)
    timeout = setTimeout(fail, 25000).unref()
    // YouTube's embedded player requires a WebView to identify its
    // client with the installed application ID as the HTTPS referrer.
    const options =
      video && origin === 'https://www.youtube-nocookie.com'
        ? { httpReferrer: 'https://com.andytechcoder.arc-rebuilt/' }
        : undefined
    void wc.loadURL(target, options).catch(() => {
      if (!ready && version === navigation) fail()
    })
  }
  function follow(url: string) {
    if (
      !valid() ||
      !ready ||
      !placed ||
      Date.now() - lastPress > 800 ||
      !webURL(url) ||
      url.length > 8192
    )
      return
    lastPress = 0
    send(ctx, 'link', { url, where: 'foreground' })
  }
  window.contentView.addChildView(view)
  previews.set(ctx, { token, close, place, reload })
  window.once('closed', close)
  chrome.once('render-process-gone', close)
  chrome.once('destroyed', close)
  chrome.once('did-start-navigation', close)
  wc.once('destroyed', () => {
    close()
    release(partition)
  })
  wc.on('render-process-gone', fail)
  wc.on('will-prevent-unload', (e) => e.preventDefault())
  wc.on('will-attach-webview', (e) => e.preventDefault())
  wc.on('select-bluetooth-device', (event, _devices, done) => {
    event.preventDefault()
    done('')
  })
  wc.on('before-mouse-event', (_event, input) => {
    if (input.type === 'mouseDown' && input.button === 'left') lastPress = Date.now()
  })
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.key === 'Enter') lastPress = Date.now()
    if (input.key === 'Escape') {
      event.preventDefault()
      setImmediate(close)
    }
  })
  wc.on('will-navigate', (event, url) => {
    if (!video && webURL(url)?.origin === origin) return
    event.preventDefault()
    follow(url)
  })
  wc.on('will-redirect', (event, address, _sameDocument, main) => {
    if (main && webURL(address)?.origin !== origin) {
      event.preventDefault()
      setImmediate(fail)
    }
  })
  wc.setWindowOpenHandler(({ url }) => {
    follow(url)
    return { action: 'deny' }
  })
  wc.on('did-fail-load', (_e, code, _reason, _url, main) => {
    if (main && code !== -3) setImmediate(fail)
  })
  wc.on('did-finish-load', () => {
    if (!valid() || webURL(wc.getURL())?.origin !== origin) return fail()
    clearTimeout(timeout)
    ready = true
    update()
    send(ctx, 'previewState', { token, state: 'ready' })
  })
  reload()
  return token
}
