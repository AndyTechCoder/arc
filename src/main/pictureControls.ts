import { BrowserWindow, type Rectangle, type WebContents } from 'electron'
import { join } from 'node:path'
import { fromGuest } from './windows'
import { guestPreferences } from './guestInfo'
import { appKit } from './appKit'

// A standby panel contains only the bundled, transparent controls. No
// website, media, input handler or session state is supplied before use.
function createControls(frame: Partial<Rectangle>, preparing = false) {
  const window = new BrowserWindow({
    ...frame,
    title: 'Picture in Picture',
    frame: false,
    transparent: true,
    hasShadow: false,
    show: false,
    roundedCorners: false,
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    acceptFirstMouse: true,
    minimizable: false,
    maximizable: false,
    movable: false,
    backgroundColor: '#00000000',
    type: 'panel',
    webPreferences: {
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      webviewTag: false,
      // An unused renderer can idle like any other background page.
      // Live controls still draw when their window is ordered out.
      backgroundThrottling: preparing,
      partition: 'arc-picture-controls',
      preload: join(__dirname, 'picture.cjs'),
    },
  })
  window.setMenu(null)
  const wc = window.webContents
  wc.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  wc.session.setPermissionCheckHandler(() => false)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (event) => event.preventDefault())
  const controls = { window, ready: false }
  window.once('ready-to-show', () => {
    controls.ready = true
  })
  const close = () => {
    if (!window.isDestroyed()) window.destroy()
  }
  wc.once('render-process-gone', close)
  void wc.loadFile(join(__dirname, 'picture.html')).catch(close)
  return controls
}

type Standby = {
  guest: WebContents
  controls?: ReturnType<typeof createControls>
  timer?: NodeJS.Timeout
  expiring?: boolean
}
let standby: Standby | undefined

function release() {
  const panel = standby
  standby = undefined
  clearTimeout(panel?.timer)
  const window = panel?.controls?.window
  if (window && !window.isDestroyed()) window.destroy()
}

export function forgetControls(guest: WebContents) {
  if (standby?.guest === guest) release()
}

function eligible(guest: WebContents) {
  if (guest.isDestroyed()) return false
  const info = guestPreferences.get(guest.id)
  if (
    !info?.prepareVideo ||
    !info.active ||
    !info.visible ||
    info.peekPage ||
    !info.autoPip ||
    info.muted
  )
    return false
  const ctx = fromGuest(guest)
  return (
    ctx?.options.mode === 'browser' &&
    !ctx.shieldPages &&
    !ctx.window.isDestroyed() &&
    ctx.window.isFocused() &&
    ctx.store.data.settings.pictureInPicture
  )
}

// Start at most one renderer. Give a tab switch time to hand the controls
// to the actual video, even if the visibility event wins the IPC race.
export function planControls(guest: WebContents) {
  if (!appKit?.pictureWindow) return
  const info = guestPreferences.get(guest.id)
  if (standby?.guest === guest) {
    if (eligible(guest)) {
      if (standby.expiring) {
        clearTimeout(standby.timer)
        standby.expiring = false
      }
    } else if (standby.controls && info?.autoPip && (!info.visible || info.windowVideo)) {
      // Background updates must not keep extending the grace period.
      if (standby.expiring) return
      standby.expiring = true
      standby.timer = setTimeout(() => forgetControls(guest), 1200).unref()
    } else release()
    return
  }
  if (!eligible(guest)) return
  release()
  const pending: Standby = { guest }
  standby = pending
  pending.timer = setTimeout(() => {
    if (standby !== pending) return
    if (!eligible(guest)) return release()
    pending.controls = createControls({ width: 224, height: 126 }, true)
    pending.controls.window.once('closed', () => {
      if (standby === pending) release()
    })
  }, 1250).unref()
}

export function takeControls(guest: WebContents, frame: Rectangle | undefined) {
  const prepared = standby?.guest === guest && standby.controls
  if (prepared && !prepared.window.isDestroyed()) {
    clearTimeout(standby?.timer)
    standby = undefined
    prepared.window.webContents.setBackgroundThrottling(false)
    return prepared
  }
  release()
  return createControls(frame ?? {})
}
