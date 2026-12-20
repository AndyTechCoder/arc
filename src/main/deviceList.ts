import type { BluetoothDevice, HIDDevice, SerialPort, USBDevice } from 'electron'
import { randomUUID } from 'node:crypto'
import { deviceName, type DeviceType, type DeviceOption } from '../shared/devices'

export type Accessory = HIDDevice | SerialPort | USBDevice | BluetoothDevice

export function deviceKey(device: Accessory) {
  return 'portId' in device ? device.portId : device.deviceId
}

function code(id: number) {
  return id.toString(16).padStart(4, '0').toUpperCase()
}

function describe(device: Accessory) {
  if ('portId' in device) {
    const port = deviceName(device.portName)?.split(/[\\/]/).at(-1)
    const name = deviceName(device.displayName)
    return { name: name || port || 'Serial port', detail: name && name !== port ? port : undefined }
  }
  if ('deviceName' in device) return { name: deviceName(device.deviceName) || 'Bluetooth device' }
  const name = 'name' in device ? deviceName(device.name) : deviceName(device.productName)
  const detail = 'manufacturerName' in device ? deviceName(device.manufacturerName) : undefined
  const fallback = 'Device ' + code(device.vendorId) + ':' + code(device.productId)
  return { name: name || fallback, detail: detail && detail !== name ? detail : undefined }
}

// Never send the native device handle, GUID or serial number to the shell.
// A removed option cannot be selected by replaying its old row token.
export class DeviceList {
  private options = new Map<string, DeviceOption>()
  constructor(list: Accessory[]) {
    this.replace(list)
  }
  replace(list: Accessory[]) {
    const next = new Set(list.map(deviceKey))
    for (const key of this.options.keys()) if (!next.has(key)) this.options.delete(key)
    for (const device of list) this.put(device)
  }
  put(device: Accessory) {
    const key = deviceKey(device)
    if (!key) return
    const option = this.options.get(key)
    this.options.set(key, { token: option?.token ?? randomUUID(), ...describe(device) })
  }
  remove(device: Accessory) {
    return this.options.delete(deviceKey(device))
  }
  publicList() {
    const names = new Map<string, number>()
    return Array.from(this.options.values(), (option) => {
      const key = option.name + '\n' + (option.detail ?? '')
      const n = (names.get(key) ?? 0) + 1
      names.set(key, n)
      return n === 1 ? option : { ...option, name: option.name + ' (' + n + ')' }
    })
  }
  resolve(token: string) {
    for (const [key, row] of this.options) if (row.token === token) return key
    return undefined
  }
}

// Chromium's hardware handle is only meaningful within one Session. Keep
// grants in memory and separate each API, origin (including port) and device.
export class DeviceGrants {
  private entries = new Map<string, { origin: string; type: DeviceType; handle: string }>()
  private key(origin: string, type: DeviceType, handle: string) {
    return JSON.stringify([origin, type, handle])
  }
  remember(origin: string, type: DeviceType, handle: string) {
    if (!handle || type === 'bluetooth') return
    this.entries.set(this.key(origin, type, handle), { origin, type, handle })
  }
  allowed(origin: string, type: DeviceType, handle: string) {
    return !!handle && this.entries.has(this.key(origin, type, handle))
  }
  forget(origin?: string, type?: DeviceType, handle?: string) {
    for (const [key, d] of this.entries)
      if (
        (!origin || d.origin === origin) &&
        (!type || d.type === type) &&
        (!handle || d.handle === handle)
      )
        this.entries.delete(key)
  }
  prune(allowed: (origin: string, type: DeviceType) => boolean) {
    for (const [key, d] of this.entries) if (!allowed(d.origin, d.type)) this.entries.delete(key)
  }
}
