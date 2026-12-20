import { contextBridge, ipcRenderer } from 'electron'
import type { TaskClient } from '../shared/tasks'

const request: TaskClient = (action) => ipcRenderer.invoke('tasks:request', action)
contextBridge.exposeInMainWorld('taskPanel', {
  request,
  onSelect(callback: () => void) {
    const run = () => callback()
    ipcRenderer.on('tasks:select', run)
    return () => {
      ipcRenderer.removeListener('tasks:select', run)
    }
  },
})
