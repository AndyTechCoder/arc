import { shortcutCode } from '../shared/shortcutCode'
import { ipcRenderer } from 'electron'
import { appIconFile } from '../shared/appIcons'

type About = { version: string; engine: string; icon: number; dark: boolean }
window.addEventListener('DOMContentLoaded', () => {
  const image = document.querySelector('img')!
  let initial = true
  ipcRenderer.on('about:details', async (_event, { version, engine, icon, dark }: About) => {
    document.documentElement.classList.toggle('dark', dark)
    document.getElementById('version')!.textContent = 'Version ' + version
    document.getElementById('engine')!.textContent = 'Chromium Engine Version ' + engine
    image.src = appIconFile(icon)
    if (initial) {
      initial = false
      await image.decode().catch(() => {})
      ipcRenderer.send('about:painted')
    }
  })
  for (const node of document.querySelectorAll<HTMLAnchorElement>('a[data-page]')) {
    node.addEventListener('click', (event) => {
      event.preventDefault()
      if (event.isTrusted) ipcRenderer.send('about:open', node.dataset.page)
    })
  }
  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted || event.isComposing || event.repeat) return
    if (
      event.key === 'Escape' ||
      (shortcutCode(event) === 'KeyW' && (process.platform === 'darwin' ? event.metaKey : event.ctrlKey))
    ) {
      event.preventDefault()
      ipcRenderer.send('about:close')
    }
  })
  ipcRenderer.send('about:ready')
})
