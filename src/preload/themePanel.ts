import { contextBridge, ipcRenderer } from 'electron'
import type { ThemePanelModel, ThemePanelInput } from '../shared/themePanel'

contextBridge.exposeInMainWorld('themePanel', {
  start(model: (initial: ThemePanelModel) => void, close: () => void) {
    ipcRenderer.once('theme-panel:model', (_, value) => model(value))
    ipcRenderer.once('theme-panel:close', () => close())
    ipcRenderer.once('theme-panel:glass', () => document.body.classList.add('native-material'))
  },
  send(input: ThemePanelInput) {
    ipcRenderer.send('theme-panel:input', input)
  },
})
