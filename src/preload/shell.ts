import './shareHost'
import './castHost'
import { watchExtensionActions, runExtension } from './extensionActions'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ArcBridge } from '../shared/bridge'

const api: ArcBridge = {
  openDroppedFiles(files, sidebarProfile) {
    const paths = files
      .slice(0, 32)
      .map((file) => webUtils.getPathForFile(file))
      .filter(Boolean)
    if (sidebarProfile !== undefined && paths.length !== files.length) return Promise.resolve([])
    return ipcRenderer.invoke('arc:dropped-files', paths, sidebarProfile)
  },
  findInPage: (request) => ipcRenderer.sendSync('arc:findInPage', request),
  watchExtensionActions,
  runExtension,
  request(name, args) {
    return ipcRenderer.invoke('arc:request', name, args)
  },
  commit(revision, patches, moved, folded) {
    return ipcRenderer.sendSync('arc:commit', revision, patches, moved, folded)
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
