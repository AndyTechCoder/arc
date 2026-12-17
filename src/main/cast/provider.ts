import { app } from 'electron'
import { browseDevices } from './discovery'
export { connectDevice } from './connection'

// Keep automated UI runs offline even if the host has real TVs nearby.
export function discover(...args: Parameters<typeof browseDevices>) {
  if (!app.isPackaged && process.env.ARC_TEST_PROFILE) return () => {}
  return browseDevices(...args)
}
