import { contextBridge, ipcRenderer } from 'electron'
import type { ManagerAPI } from '../shared/savedData'

const api: ManagerAPI = {
  start: () => ipcRenderer.invoke('entries:start'),
  request: (command) => ipcRenderer.invoke('entries:request', command),
  onLock: (handler) => {
    const call = () => handler()
    ipcRenderer.on('entries:locked', call)
    return () => {
      ipcRenderer.removeListener('entries:locked', call)
    }
  },
  close: () => ipcRenderer.send('entries:close'),
}
contextBridge.exposeInMainWorld('savedData', api)
