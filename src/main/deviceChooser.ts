import { webContents, type Session, type WebContents, type WebFrameMain } from 'electron'
import {
  deviceOrigin,
  deviceTypes,
  type DeviceAnswer,
  type DeviceQuestion,
  type DeviceType,
} from '../shared/devices'
import { checkGrants } from '../shared/permissions'
import { uid } from '../shared/workspace'
import {
  whenDestroyed,
  fromGuest,
  send,
  whenMoved,
  whenMainNavigation,
  type WindowContext,
} from './windows'
import { deviceKey, DeviceGrants, DeviceList, type Accessory } from './deviceList'

type ProfileDevices = {
  grants: DeviceGrants
  allowed: (origin: string, type: DeviceType) => boolean
}
type Pairing = Exclude<DeviceQuestion, { step: 'select' }>
type Picker = {
  id: string
  owner: WindowContext
  origin: string
  type: DeviceType
  profile: ProfileDevices
  list?: DeviceList
  publish: () => void
  finish: (answer?: DeviceAnswer) => void
  valid: () => boolean
}
const sessions = new WeakMap<Session, ProfileDevices>()
const profiles = new WeakMap<WindowContext['shared'], Set<ProfileDevices>>()
const active = new WeakSet<WebContents>()
const pending = new Map<WebContents, Picker>()
const bluetooth = new Map<WebContents, { origin: string; deviceId: string; profile: ProfileDevices }>()

function top(frame: WebFrameMain | null) {
  if (!frame || frame.detached) return
  const guest = webContents.fromFrame(frame)
  if (guest && !guest.isDestroyed() && guest.mainFrame === frame) return guest
  return undefined
}

export function deviceFocus(guest: WebContents, visible: boolean) {
  if (visible) active.add(guest)
  else {
    active.delete(guest)
    pending.get(guest)?.finish()
  }
}

export function refreshDevices(ctx: WindowContext) {
  for (const profile of profiles.get(ctx.shared) ?? []) profile.grants.prune(profile.allowed)
  for (const [guest, info] of bluetooth)
    if (!info.profile.allowed(info.origin, 'bluetooth')) bluetooth.delete(guest)
  for (const picker of pending.values())
    if (picker.owner.shared === ctx.shared && !picker.valid()) picker.finish()
}

export function forgetDevices(ses: Session, origin?: string) {
  const profile = sessions.get(ses)
  if (!profile) return
  profile.grants.forget(origin)
  for (const [guest, info] of bluetooth)
    if (info.profile === profile && (!origin || info.origin === origin)) bluetooth.delete(guest)
  for (const picker of pending.values())
    if (picker.profile === profile && (!origin || picker.origin === origin)) picker.finish()
}

export function answerDevice(owner: WindowContext, answer: DeviceAnswer) {
  for (const picker of pending.values())
    if (picker.id === answer.id && picker.owner === owner) return picker.finish(answer)
}

// This check only enables Chromium to ask for a device. It never authorizes
// a particular accessory. Service workers and embedded frames cannot prompt.
export function canRequestDevice(
  guest: WebContents | null,
  origin: string,
  type: DeviceType,
  details: {
    isMainFrame: boolean
    securityOrigin?: string
    embeddingOrigin?: string
    requestingUrl?: string
  },
) {
  return (
    !!guest &&
    !!fromGuest(guest) &&
    details.isMainFrame !== false &&
    (!details.securityOrigin || deviceOrigin(details.securityOrigin) === origin) &&
    (!details.embeddingOrigin || deviceOrigin(details.embeddingOrigin) === origin) &&
    (!details.requestingUrl || deviceOrigin(details.requestingUrl) === origin) &&
    deviceOrigin(guest.getURL()) === origin &&
    !!sessions.get(guest.session)?.allowed(origin, type)
  )
}

function ask(
  ses: Session,
  guest: WebContents | undefined,
  type: DeviceType,
  devices: Accessory[],
  reply: (id?: string, pin?: string) => void,
  pair?: Pairing,
) {
  const profile = sessions.get(ses)
  if (!profile || !guest || guest.isDestroyed() || guest.session !== ses) return reply()
  const owner = fromGuest(guest)
  const origin = deviceOrigin(guest.getURL())
  if (!owner || !origin || !owner.window.isFocused()) return reply()
  const valid = () =>
    active.has(guest) &&
    fromGuest(guest) === owner &&
    deviceOrigin(guest.getURL()) === origin &&
    profile.allowed(origin, type)
  if (!valid()) return reply()
  const old = pending.get(guest)
  if (old) {
    // Bluetooth reports a fresh snapshot several times for a single scan.
    if (!pair && type === 'bluetooth' && old.type === type && old.list && old.valid()) {
      old.list.replace(devices)
      return old.publish()
    }
    return reply()
  }
  const list = pair ? undefined : new DeviceList(devices)
  const id = uid()
  const publish = () =>
    send(owner, 'permission', {
      guestId: guest.id,
      origin,
      id,
      permission: type,
      label: deviceTypes[type],
      device: pair ?? { type, step: 'select', options: list!.publicList() },
    })
  const finish = (answer?: DeviceAnswer) => {
    if (pending.get(guest)?.id !== id) return
    pending.delete(guest)
    clearTimeout(timeout)
    unregister()
    guest.off('destroyed', cancel)
    guest.off('did-start-navigation', navigating)
    owner.window.off('closed', cancel)
    send(owner, 'permissionClosed', id)
    if (!answer || answer.action === 'cancel' || !valid() || !owner.window.isFocused()) return reply()
    if (pair) {
      const selected = bluetooth.get(guest)
      if (!selected || answer.action !== 'pair' || selected.origin !== origin) return reply()
      if (pair.step !== 'providePin') return reply(selected.deviceId)
      if (typeof answer.pin !== 'string' || !/^[\x20-\x7e]{1,16}$/.test(answer.pin)) return reply()
      return reply(selected.deviceId, answer.pin)
    }
    const handle = answer.action === 'connect' && list?.resolve(answer.token)
    if (!handle) return reply()
    if (type === 'bluetooth') bluetooth.set(guest, { origin, deviceId: handle, profile })
    else profile.grants.remember(origin, type, handle)
    reply(handle)
  }
  const cancel = () => finish()
  const navigating = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  }
  const unregister = whenMoved(guest, cancel)
  guest.once('destroyed', cancel)
  guest.on('did-start-navigation', navigating)
  owner.window.once('closed', cancel)
  const timeout = setTimeout(cancel, 120_000)
  pending.set(guest, { id, owner, origin, type, list, publish, finish, valid, profile })
  publish()
}

export function watchBluetooth(guest: WebContents) {
  const reset = () => {
    bluetooth.delete(guest)
  }
  whenDestroyed(guest, reset)
  whenMoved(guest, () => {
    reset()
    deviceFocus(guest, false)
  })
  whenMainNavigation(guest, (e) => {
    if (!e.isSameDocument) reset()
  })
  guest.on('select-bluetooth-device', (event, devices, callback) => {
    // Without preventDefault Electron picks the first nearby device.
    event.preventDefault()
    ask(guest.session, guest, 'bluetooth', devices, (id) => callback(id ?? ''))
  })
}

export function setupDevices(ses: Session, ctx: WindowContext, profileId: string) {
  const store = ctx.shared
  const profile: ProfileDevices = {
    grants: new DeviceGrants(),
    allowed(origin, type) {
      const p = store.data.profiles.find((p) => p.id === profileId)
      return !!p && !checkGrants(p.sites[origin]?.permissions, [type], p.blockedPermissions).denied
    },
  }
  const set = profiles.get(store) ?? new Set<ProfileDevices>()
  set.add(profile)
  profiles.set(store, set)
  sessions.set(ses, profile)
  if (ctx.options.mode === 'incognito') ctx.window.once('closed', () => forgetDevices(ses))

  ses.setDevicePermissionHandler(({ origin, deviceType, device }) => {
    const site = deviceOrigin(origin)
    return (
      !!site &&
      profile.allowed(site, deviceType) &&
      profile.grants.allowed(site, deviceType, deviceKey(device))
    )
  })
  ses.on('select-hid-device', (e, { frame, deviceList }, cb) => {
    e.preventDefault()
    ask(ses, top(frame), 'hid', deviceList, cb)
  })
  ses.on('select-usb-device', (e, { frame, deviceList }, cb) => {
    e.preventDefault()
    ask(ses, top(frame), 'usb', deviceList, cb)
  })
  ses.on('select-serial-port', (e, ports, guest, cb) => {
    e.preventDefault()
    ask(ses, guest, 'serial', ports, (id) => cb(id ?? ''))
  })
  // CoreBluetooth presents its own pairing confirmation on macOS.
  if (process.platform !== 'darwin')
    ses.setBluetoothPairingHandler(({ frame, pairingKind, deviceId, pin }, cb) => {
      const guest = top(frame)
      const selected = guest && bluetooth.get(guest)
      if (
        !guest ||
        !selected ||
        selected.deviceId !== deviceId ||
        selected.origin !== deviceOrigin(guest.getURL()) ||
        (pairingKind === 'confirmPin' && !pin)
      )
        return cb({ confirmed: false })
      ask(
        ses,
        guest,
        'bluetooth',
        [],
        (id, input) => cb(id ? { confirmed: true, pin: input } : { confirmed: false }),
        { type: 'bluetooth', step: pairingKind, pin: pairingKind === 'confirmPin' ? pin : undefined },
      )
    })
  function change(guest: WebContents | undefined, type: DeviceType, device: Accessory, remove = false) {
    if (remove) profile.grants.forget(undefined, type, deviceKey(device))
    const p = guest && pending.get(guest)
    if (!p?.list || p.type !== type || p.profile !== profile) return
    if (!p.valid()) return p.finish()
    if (remove) p.list.remove(device)
    else p.list.put(device)
    p.publish()
  }
  ses.on('hid-device-added', (_e, { frame, device }) => change(top(frame), 'hid', device))
  ses.on('hid-device-removed', (_e, { frame, device }) => change(top(frame), 'hid', device, true))
  ses.on('usb-device-added', (_e, d, g) => change(g, 'usb', d))
  ses.on('usb-device-removed', (_e, d, g) => change(g, 'usb', d, true))
  ses.on('serial-port-added', (_e, d, g) => change(g, 'serial', d))
  ses.on('serial-port-removed', (_e, d, g) => change(g, 'serial', d, true))
  function revoke(origin: string | undefined, type: DeviceType, d: Accessory) {
    profile.grants.forget(origin ? deviceOrigin(origin) : undefined, type, deviceKey(d))
  }
  ses.on('hid-device-revoked', (_e, d) => revoke(d.origin, 'hid', d.device))
  ses.on('usb-device-revoked', (_e, d) => revoke(d.origin, 'usb', d.device))
  ses.on('serial-port-revoked', (_e, d) => revoke(d.origin, 'serial', d.port))
}
