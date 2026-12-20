import type { ID } from './types'
export { secureWebOrigin as deviceOrigin } from './urls'

export const deviceTypes = {
  usb: 'USB devices',
  serial: 'Serial ports',
  hid: 'Human interface devices',
  bluetooth: 'Bluetooth devices',
} as const
export type DeviceType = keyof typeof deviceTypes
export type DeviceOption = { token: ID; name: string; detail?: string }
export type DeviceQuestion =
  | { step: 'select'; type: DeviceType; options: DeviceOption[] }
  | { step: 'confirm' | 'confirmPin' | 'providePin'; type: 'bluetooth'; pin?: string }
export type DeviceAnswer = { id: ID } & (
  { action: 'cancel' } | { action: 'connect'; token: ID } | { action: 'pair'; pin?: string }
)

export function isDeviceType(value: string): value is DeviceType {
  return Object.hasOwn(deviceTypes, value)
}

// Hardware names are supplied by the device itself. Keep them on a single
// line and prevent them from altering the direction of the origin or buttons.
export function deviceName(label?: string) {
  return typeof label === 'string'
    ? label
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 90)
    : ''
}
