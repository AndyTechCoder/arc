import { ipcRenderer } from 'electron'
import type { UpdatePanel } from '../shared/updates'

let current: UpdatePanel | undefined
function render(view: UpdatePanel) {
  const primary = document.querySelector<HTMLButtonElement>('#primary')!
  const later = document.querySelector<HTMLButtonElement>('#later')!
  const icon = document.querySelector('img')!
  if (Number.isInteger(view.icon) && view.icon >= 1 && view.icon <= 6)
    icon.src = './icon-' + view.icon + '.png'
  document.querySelector('#version')!.textContent = view.version
  const [text, action, secondary] = (
    {
      checking: ['Checking for updates...', 'Cancel', false],
      current: ['Your browser is up to date', 'Close', false],
      available: ['A new version is available', 'View Download', true],
      source: ['Latest build on GitHub · ' + view.number, 'View Build', true],
      failed: ['Couldn’t check for updates', 'Download manually', true],
    } as const
  )[view.state]
  document.querySelector('[role=status]')!.textContent = text
  const build = document.querySelector<HTMLButtonElement>('#build')!
  build.hidden = !view.installer
  primary.textContent = view.installer ? 'Download' : action
  if (view.installer) {
    const { chip, size, version } = view.installer
    build.textContent = version + ' · ' + chip + ' · ' + size + ' MB'
    build.title = 'View build ' + view.number + ' on GitHub'
    const note = document.createElement('span')
    note.textContent = 'GitHub sign-in required'
    primary.append(note)
  }
  later.hidden = !secondary
  later.textContent = view.state === 'failed' ? 'Close' : 'Later'
}
ipcRenderer.on('arc:update', (_, view: UpdatePanel) => {
  current = view
  if (document.readyState !== 'loading') render(view)
})
window.addEventListener('DOMContentLoaded', () => {
  if (current) render(current)
  const primary = document.querySelector<HTMLButtonElement>('#primary')!
  const later = document.querySelector<HTMLButtonElement>('#later')!
  document.querySelector<HTMLButtonElement>('#build')!.onclick = () => send('build')
  const send = (action: 'close' | 'open' | 'build') => ipcRenderer.send('arc:update-action', action)
  primary.onclick = () => send(later.hidden ? 'close' : 'open')
  later.onclick = () => send('close')
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.repeat && document.activeElement === document.body) {
      event.preventDefault()
      primary.click()
    }
  })
})
