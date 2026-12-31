import { contextBridge } from 'electron'

// Registered only for web documents and service workers in an opted-in
// Profile. No callback, Profile identifier or Electron API crosses worlds.
function publish() {
  const prototype = Object.getPrototypeOf(navigator)
  if (Object.getOwnPropertyDescriptor(prototype, 'globalPrivacyControl')?.configurable === false) return
  Object.defineProperty(prototype, 'globalPrivacyControl', {
    enumerable: true,
    configurable: true,
    get() {
      return true
    },
  })
}
if (process.contextIsolated) contextBridge.executeInMainWorld({ func: publish })
else publish()
