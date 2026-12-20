import { ipcRenderer } from 'electron'
window.addEventListener('DOMContentLoaded', () => {
  const args = new URLSearchParams(location.search)
  const label = document.getElementById('host')!
  const site = args.get('host') ?? ''
  const isolate = document.createElement('bdi')
  isolate.dir = 'ltr'
  isolate.textContent = site
  label.replaceChildren(isolate)
  label.title = site
  const back = document.getElementById('back')!
  back.hidden = args.get('back') !== '1'
  back.onclick = () => ipcRenderer.send('arc:document-control', 'back')
  document.getElementById('close')!.onclick = () => ipcRenderer.send('arc:document-control', 'close')
})
