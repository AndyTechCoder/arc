import { shortcutCode } from '../shared/shortcutCode'
import { ipcRenderer } from 'electron'

window.addEventListener('DOMContentLoaded', () => {
  if (process.platform === 'darwin') document.getElementById('traffic')!.remove()
  const act = (action: string) => ipcRenderer.send('guide:action', action)
  document.querySelector('#close')?.addEventListener('click', () => act('close'))
  window.addEventListener('keydown', (event) => {
    if (event.isComposing || event.repeat) return
    if (
      event.key === 'Escape' ||
      (shortcutCode(event) === 'KeyW' && (process.platform === 'darwin' ? event.metaKey : event.ctrlKey))
    ) {
      event.preventDefault()
      act('close')
    }
  })
  document.getElementById('all')!.addEventListener('click', () => act('all'))
  let first = true
  ipcRenderer.on('guide:keys', (_, keys: string[][]) => {
    document.querySelectorAll('dd').forEach((row, index) => {
      const parts = keys[index]
      row.replaceChildren()
      if (!parts?.length) {
        row.textContent = 'Unassigned'
        return
      }
      for (const part of parts) {
        const cap = document.createElement('kbd')
        if (part.length > 1) cap.className = part.length > 5 ? 'long' : 'wide'
        cap.textContent = part
        row.appendChild(cap)
      }
    })
    if (first) {
      first = false
      void document.fonts.ready.then(() => requestAnimationFrame(() => act('painted')))
    }
  })
  act('ready')
})
