import './shareHost'
import { contextBridge, ipcRenderer } from 'electron'
import type { ArcBridge } from '../shared/bridge'

const api: ArcBridge = {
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
