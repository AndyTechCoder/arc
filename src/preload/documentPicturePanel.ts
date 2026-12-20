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

if (process.platform === 'linux')
  window.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('header')!
    header.classList.add('manual-drag')
    let pointer = -1
    header.addEventListener('pointerdown', (event) => {
      if (
        !event.isTrusted ||
        event.button !== 0 ||
        !event.isPrimary ||
        (event.target as HTMLElement).closest('button')
      )
        return
      header.setPointerCapture(event.pointerId)
      pointer = event.pointerId
      ipcRenderer.send('arc:document-drag', 'begin')
    })
    header.addEventListener('pointermove', (event) => {
      if (event.isTrusted && event.pointerId === pointer) ipcRenderer.send('arc:document-drag', 'move')
    })
    header.addEventListener('lostpointercapture', (event) => {
      if (event.pointerId !== pointer) return
      pointer = -1
      ipcRenderer.send('arc:document-drag', 'end')
    })
  })
