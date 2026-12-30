import { Monitor, MousePointer2, type LucideIcon } from 'lucide-react'
import type { SiteIconName } from './SettingsIcons'
import type { SettingsRoute } from '../../shared/browserSettings'
import { permissionDefault } from '../../shared/permissions'

export type Permission = {
  route: SettingsRoute
  key: string
  description: string
  icon: LucideIcon | SiteIconName
}
export const categories: Permission[] = [
  {
    route: 'content/location',
    key: 'geolocation',
    description: 'see your location',
    icon: 'settings:location-on',
  },
  { route: 'content/camera', key: 'media:video', description: 'use your camera', icon: 'cr:videocam' },
  {
    route: 'content/microphone',
    key: 'media:audio',
    description: 'use your microphone',
    icon: 'privacy:mic',
  },
  {
    route: 'content/sensors',
    key: 'sensors',
    description: 'use motion sensors',
    icon: 'privacy:sensors',
  },
  {
    route: 'content/notifications',
    key: 'notifications',
    description: 'send notifications',
    icon: 'privacy:notifications',
  },
  {
    route: 'content/javascript',
    key: 'javascript',
    description: 'use JavaScript',
    icon: 'privacy:code',
  },
  { route: 'content/images', key: 'images', description: 'show images', icon: 'privacy:imagesmode' },
  {
    route: 'content/popups',
    key: 'popups',
    description: 'send pop-ups',
    icon: 'cr:open-in-new',
  },
  {
    route: 'content/automaticDownloads',
    key: 'automatic-downloads',
    description: 'automatically download multiple files',
    icon: 'cr:download',
  },
  {
    route: 'content/backgroundSync',
    key: 'background-sync',
    description: 'sync in the background',
    icon: 'cr:sync',
  },
  { route: 'content/sound', key: 'sound', description: 'play sound', icon: 'privacy:volume-up' },
  {
    route: 'content/screenWakeLock',
    key: 'screen-wake-lock',
    description: 'keep the screen awake',
    icon: Monitor,
  },
  {
    route: 'content/persistentStorage',
    key: 'persistent-storage',
    description: 'store persistent data',
    icon: 'privacy:database',
  },
  {
    route: 'content/clipboard',
    key: 'clipboard-read',
    description: 'read your clipboard',
    icon: 'privacy:content-paste',
  },
  {
    route: 'content/pointerLock',
    key: 'pointerLock',
    description: 'lock your mouse pointer',
    icon: MousePointer2,
  },
  {
    route: 'content/keyboardLock',
    key: 'keyboardLock',
    description: 'override your keyboard input',
    icon: 'settings20:keyboard-lock',
  },
  {
    route: 'content/automaticFullScreen',
    key: 'automatic-fullscreen',
    description: 'enter full screen automatically',
    icon: 'cr:fullscreen',
  },
  {
    route: 'content/localFonts',
    key: 'local-fonts',
    description: 'use fonts installed on your device',
    icon: 'privacy:font-download',
  },
  {
    route: 'content/usbDevices',
    key: 'usb',
    description: 'connect to USB devices',
    icon: 'privacy:usb',
  },
  {
    route: 'content/hidDevices',
    key: 'hid',
    description: 'connect to HID devices',
    icon: 'privacy:videogame-asset',
  },
  {
    route: 'content/serialPorts',
    key: 'serial',
    description: 'connect to serial ports',
    icon: 'privacy:developer-board',
  },
  {
    route: 'content/bluetoothDevices',
    key: 'bluetooth',
    description: 'connect to Bluetooth devices',
    icon: 'settings:bluetooth',
  },
  {
    route: 'content/midiDevices',
    key: 'midi',
    description: 'connect to MIDI devices',
    icon: 'privacy:piano',
  },
  {
    route: 'content/idleDetection',
    key: 'idle-detection',
    description: 'know when you’re actively using your device',
    icon: 'settings:devices',
  },
  {
    route: 'content/windowManagement',
    key: 'window-management',
    description: 'manage windows on all your displays',
    icon: 'privacy:select-window',
  },
  {
    route: 'content/localNetwork',
    key: 'local-network',
    description: 'access other devices on your local network',
    icon: 'settings20:router',
  },
  {
    route: 'content/loopbackNetwork',
    key: 'loopback-network',
    description: 'access other apps and services on this device',
    icon: 'settings20:desktop-windows',
  },
]
export function permissionCategory(route: SettingsRoute) {
  return categories.find((item) => item.route === route)
}

export function description(item: Permission, blocked?: boolean) {
  if (item.key === 'automatic-fullscreen')
    return 'Sites cannot enter full screen automatically unless you allow them to'
  const direct = item.key === 'popups' || permissionDefault(item.key) === 'allow'
  return (
    (blocked ? 'Don’t allow sites to ' : direct ? 'Sites can ' : 'Sites can ask to ') + item.description
  )
}
