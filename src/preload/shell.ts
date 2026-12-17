import './shareHost'
import './castHost'
import { watchExtensionActions, runExtension } from './extensionActions'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ArcBridge } from '../shared/bridge'

const api: ArcBridge = {
  openDroppedFiles(files) {
    const paths = files
      .slice(0, 32)
      .map((file) => webUtils.getPathForFile(file))
      .filter(Boolean)
    return ipcRenderer.invoke('arc:dropped-files', paths)
  },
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
