import { contextBridge } from 'electron'

// Only installed on web documents when the Profile sends DNT: 1.
function publish() {
  const prototype = Object.getPrototypeOf(navigator)
  if (Object.getOwnPropertyDescriptor(prototype, 'doNotTrack')?.configurable === false) return
  Object.defineProperty(prototype, 'doNotTrack', {
    enumerable: true,
    configurable: true,
    get() {
      return '1'
    },
  })
}
if (process.contextIsolated) contextBridge.executeInMainWorld({ func: publish })
else publish()
