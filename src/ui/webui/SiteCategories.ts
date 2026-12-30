import {
  Monitor,
  MousePointer2,
  MonitorOff,
  DatabaseX,
  MousePointer2Off,
  BluetoothOff,
  type LucideIcon,
} from 'lucide-react'
import type { SiteIconName } from './SettingsIcons'
import type { SettingsRoute } from '../../shared/browserSettings'
import { permissionDefault } from '../../shared/permissions'

export type Permission = {
  route: SettingsRoute
  key: string
  description: string
  icon: LucideIcon | SiteIconName
  blockedIcon?: LucideIcon | SiteIconName
  explanation: string
  warning?: string
}
export const categories: Permission[] = [
  {
    route: 'content/location',
    key: 'geolocation',
    description: 'see your location',
    icon: 'settings:location-on',
    blockedIcon: 'privacy:location-off',
    explanation:
      'Sites usually use your location for relevant features or info, like local news or nearby shops',
  },
  {
    route: 'content/camera',
    key: 'media:video',
    description: 'use your camera',
    icon: 'cr:videocam',
    blockedIcon: 'privacy:videocam-off',
    explanation: 'Sites usually use your video camera for communication features like video chatting',
    warning: "Features that need a camera won't work",
  },
  {
    route: 'content/microphone',
    key: 'media:audio',
    description: 'use your microphone',
    icon: 'privacy:mic',
    blockedIcon: 'privacy:mic-off',
    explanation: 'Sites usually use your microphone for communication features like video chatting',
    warning: "Features that need a microphone won't work",
  },
  {
    route: 'content/sensors',
    key: 'sensors',
    description: 'use motion sensors',
    icon: 'privacy:sensors',
    blockedIcon: 'privacy:sensors-off',
    explanation:
      "Sites usually use your device's motion sensors for features like virtual reality or fitness tracking",
    warning: "Features that need motion sensors won't work",
  },
  {
    route: 'content/notifications',
    key: 'notifications',
    description: 'send notifications',
    icon: 'privacy:notifications',
    blockedIcon: 'privacy:notifications-off',
    explanation:
      'Sites usually send notifications to let you know about breaking news or chat messages.',
  },
  {
    route: 'content/javascript',
    key: 'javascript',
    description: 'use JavaScript',
    icon: 'privacy:code',
    blockedIcon: 'privacy:code-off',
    explanation:
      'Sites usually use JavaScript to display interactive features, like video games or web forms',
  },
  {
    route: 'content/images',
    key: 'images',
    description: 'show images',
    icon: 'privacy:imagesmode',
    blockedIcon: 'privacy:hide-image',
    explanation:
      'Sites usually show images to provide illustration, like photos for online stores or news articles',
    warning: "Features that need images won't work",
  },
  {
    route: 'content/popups',
    key: 'popups',
    description: 'send pop-ups',
    icon: 'cr:open-in-new',
    blockedIcon: 'privacy:open-in-new-off',
    explanation:
      'Sites might send pop-ups to show ads, or use redirects to lead you to websites you may not want to visit',
  },
  {
    route: 'content/automaticDownloads',
    key: 'automatic-downloads',
    description: 'automatically download multiple files',
    icon: 'cr:download',
    blockedIcon: 'privacy:file-download-off',
    explanation: 'Sites might automatically download related files together to save you time',
  },
  {
    route: 'content/backgroundSync',
    key: 'background-sync',
    description: 'sync in the background',
    icon: 'cr:sync',
    blockedIcon: 'privacy:sync-disabled',
    explanation:
      'After you leave a site, it can keep syncing to finish tasks, like uploading photos or sending a chat message',
    warning: 'After closing a page, tasks you started might not finish',
  },
  {
    route: 'content/sound',
    key: 'sound',
    description: 'play sound',
    icon: 'privacy:volume-up',
    blockedIcon: 'privacy:volume-off',
    explanation: 'Sites might play sound to provide audio for music, videos, and other media',
    warning: "Features that need sound won't work",
  },
  {
    route: 'content/screenWakeLock',
    key: 'screen-wake-lock',
    description: 'keep the screen awake',
    icon: Monitor,
    blockedIcon: MonitorOff,
    explanation: 'Sites can keep your screen awake while you follow a recipe or watch a presentation',
  },
  {
    route: 'content/persistentStorage',
    key: 'persistent-storage',
    description: 'store persistent data',
    icon: 'privacy:database',
    blockedIcon: DatabaseX,
    explanation:
      'Sites can ask to keep files on this device for offline use, even when storage space runs low',
  },
  {
    route: 'content/clipboard',
    key: 'clipboard-read',
    description: 'read your clipboard',
    icon: 'privacy:content-paste',
    blockedIcon: 'privacy:content-paste-off',
    explanation:
      'Sites usually read your clipboard for features like keeping the formatting of text you copied',
  },
  {
    route: 'content/pointerLock',
    key: 'pointerLock',
    description: 'lock your mouse pointer',
    icon: MousePointer2,
    blockedIcon: MousePointer2Off,
    explanation: 'Sites can lock your mouse pointer for games and other interactive features',
  },
  {
    route: 'content/keyboardLock',
    key: 'keyboardLock',
    description: 'override your keyboard input',
    icon: 'settings20:keyboard-lock',
    blockedIcon: 'settings20:keyboard-lock-off',
    explanation:
      'Sites use this feature to override the input of your keyboard, like for games or remote desktop apps',
  },
  {
    route: 'content/automaticFullScreen',
    key: 'automatic-fullscreen',
    description: 'enter full screen automatically',
    icon: 'cr:fullscreen',
    explanation:
      'Sites use this feature to enter full screen automatically. Typically, entering full screen requires user interaction.',
  },
  {
    route: 'content/localFonts',
    key: 'local-fonts',
    description: 'use fonts installed on your device',
    icon: 'privacy:font-download',
    blockedIcon: 'privacy:font-download-off',
    explanation:
      'Sites usually use your fonts so you can create high-fidelity content with online design and graphics tools',
  },
  {
    route: 'content/usbDevices',
    key: 'usb',
    description: 'connect to USB devices',
    icon: 'privacy:usb',
    blockedIcon: 'privacy:usb-off',
    explanation:
      'Sites usually connect to USB devices for features like printing a document or saving to a storage device',
  },
  {
    route: 'content/hidDevices',
    key: 'hid',
    description: 'connect to HID devices',
    icon: 'privacy:videogame-asset',
    blockedIcon: 'privacy:videogame-asset-off',
    explanation:
      'Sites usually connect to HID devices for features that use uncommon keyboards, game controllers, and other devices',
  },
  {
    route: 'content/serialPorts',
    key: 'serial',
    description: 'connect to serial ports',
    icon: 'privacy:developer-board',
    blockedIcon: 'privacy:developer-board-off',
    explanation:
      'Sites usually connect to serial ports for data transfer features, like setting up your network',
  },
  {
    route: 'content/bluetoothDevices',
    key: 'bluetooth',
    description: 'connect to Bluetooth devices',
    icon: 'settings:bluetooth',
    blockedIcon: BluetoothOff,
    explanation: 'Sites can ask to connect to nearby Bluetooth devices like fitness trackers',
  },
  {
    route: 'content/midiDevices',
    key: 'midi',
    description: 'connect to MIDI devices',
    icon: 'privacy:piano',
    blockedIcon: 'privacy:piano-off',
    explanation:
      'Sites usually ask to control and reprogram MIDI devices to create music, edit music, or update device firmware',
  },
  {
    route: 'content/idleDetection',
    key: 'idle-detection',
    description: 'know when you’re actively using your device',
    icon: 'settings:devices',
    blockedIcon: 'privacy:devices-off',
    explanation:
      "Sites usually detect when you're actively using your device to set your availability on chat apps",
  },
  {
    route: 'content/windowManagement',
    key: 'window-management',
    description: 'manage windows on all your displays',
    icon: 'privacy:select-window',
    blockedIcon: 'privacy:select-window-off',
    explanation:
      'Sites usually ask for information about your displays so they can open and place windows intelligently, like showing documents or full-screen content side by side',
  },
  {
    route: 'content/localNetwork',
    key: 'local-network',
    description: 'access other devices on your local network',
    icon: 'settings20:router',
    blockedIcon: 'settings20:router-off',
    explanation: 'Sites can use this feature to access other devices on your local network',
  },
  {
    route: 'content/loopbackNetwork',
    key: 'loopback-network',
    description: 'access other apps and services on this device',
    icon: 'settings20:desktop-windows',
    blockedIcon: 'settings20:desktop-access-disabled',
    explanation: 'Sites can use this feature to access other apps and services on this device',
  },
]
export function permissionCategory(route: SettingsRoute) {
  return categories.find((item) => item.route === route)
}

export function description(item: Permission, blocked?: boolean) {
  if (item.key === 'automatic-fullscreen')
    return 'Sites cannot enter full screen automatically unless you allow them to'
  if (item.key === 'geolocation' && !blocked) return 'Sites can ask for your location'
  if (item.key === 'background-sync')
    return blocked
      ? "Don't allow closed sites to finish sending or receiving data"
      : 'Recently closed sites can finish sending and receiving data'
  if (item.key === 'clipboard-read')
    return blocked
      ? "Don't allow sites to see text or images on your clipboard"
      : 'Sites can ask to see text and images on your clipboard'
  const direct = item.key === 'popups' || permissionDefault(item.key) === 'allow'
  return (
    (blocked ? "Don't allow sites to " : direct ? 'Sites can ' : 'Sites can ask to ') + item.description
  )
}
