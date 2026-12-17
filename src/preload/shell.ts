import './shareHost'
import './castHost'
import { watchExtensionActions, runExtension } from './extensionActions'
import { contextBridge, ipcRenderer } from 'electron'
import type { ArcBridge } from '../shared/bridge'

const api: ArcBridge = {
  findInPage: (request) => ipcRenderer.sendSync('arc:findInPage', request),
  watchExtensionActions,
  runExtension,
  request(name, args) {
    return ipcRenderer.invoke('arc:request', name, args)
  },
  commit(revision, patches) {
    return ipcRenderer.sendSync('arc:commit', revision, patches)
  },
  on(name, listener) {
    const channel = 'arc:notice:' + name
    const receive = (_: unknown, value: unknown) => listener(value as Parameters<typeof listener>[0])
    ipcRenderer.on(channel, receive)
    return () => {
      ipcRenderer.removeListener(channel, receive)
    }
  },
}
contextBridge.exposeInMainWorld('arc', api)
