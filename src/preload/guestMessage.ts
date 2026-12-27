import { ipcRenderer } from 'electron'

export const nativeGuest = process.argv.includes('--arc-native-page')
export function sendGuestMessage(channel: string, ...args: unknown[]) {
  if (nativeGuest) ipcRenderer.send('arc:page-message', channel, ...args)
  else ipcRenderer.sendToHost(channel, ...args)
}
