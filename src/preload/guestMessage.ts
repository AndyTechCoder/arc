import { ipcRenderer } from 'electron'

const native = process.argv.includes('--arc-native-page')
export function sendGuestMessage(channel: string, ...args: unknown[]) {
  if (native) ipcRenderer.send('arc:page-message', channel, ...args)
  else ipcRenderer.sendToHost(channel, ...args)
}
