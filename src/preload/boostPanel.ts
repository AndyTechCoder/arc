import { contextBridge, ipcRenderer } from 'electron'
import type { EditorModel, EditorStart, PanelInput } from '../shared/boostPanel'

contextBridge.exposeInMainWorld('boostPanel', {
  start(
    ready: (start: EditorStart) => void,
    model: (value: EditorModel, sequence: number) => void,
    inset: (offset: number) => void,
  ) {
    ipcRenderer.on('boost-panel:glass', (_, enabled) =>
      document.body.classList.toggle('boost-material', !!enabled),
    )
    ipcRenderer.once('boost-panel:start', (_, data) => ready(data))
    ipcRenderer.on('boost-panel:model', (_, value, sequence) => model(value, sequence))
    ipcRenderer.on('boost-panel:inset', (_, offset) => inset(offset))
  },
  send(input: PanelInput) {
    ipcRenderer.send('boost-panel:input', input)
  },
  menu(saved: boolean, edited: boolean) {
    return ipcRenderer.invoke('boost-panel:menu', saved, edited)
  },
})
