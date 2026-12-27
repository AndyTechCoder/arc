import { ipcRenderer } from 'electron'
import type { PasskeyPrompt } from '../main/passkeyAccount'

window.addEventListener('DOMContentLoaded', () => {
  const cancel = document.querySelector<HTMLButtonElement>('#cancel')!
  const dismiss = () => ipcRenderer.send('sign-in:done')
  cancel.addEventListener('click', dismiss)
  document.addEventListener('keydown', (event) => {
    if (event.isComposing || event.key !== 'Escape') return
    event.preventDefault()
    dismiss()
  })
  ipcRenderer.once('sign-in:origin', (_, { origin, site, rows }: PasskeyPrompt) => {
    document.getElementById('site')!.textContent = site
    document.getElementById('origin')!.textContent = origin
    const list = document.querySelector('main')!
    const template = document.querySelector('template')!
    const buttons = rows.map(({ title, subtitle }, i) => {
      const row = template.content.firstElementChild!.cloneNode(true) as HTMLButtonElement
      const [name, extra] = row.querySelectorAll('bdi')
      name.textContent = title
      extra.textContent = subtitle
      row.querySelector('small')!.hidden = !subtitle
      row.addEventListener('click', (event) => {
        if (event.isTrusted && !row.disabled) ipcRenderer.send('sign-in:done', i)
      })
      list.append(row)
      return row
    })
    document.addEventListener('keydown', (event) => {
      if (
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
      )
        return
      event.preventDefault()
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'ArrowDown' ? i + 1 : i <= 0 ? buttons.length - 1 : i - 1
      buttons[next % buttons.length].focus()
    })
    ipcRenderer.once('sign-in:shown', (_, delay: number) => {
      cancel.focus()
      setTimeout(() => {
        for (const button of buttons) button.disabled = false
      }, delay)
    })
    ipcRenderer.send('sign-in:prepared')
  })
  ipcRenderer.send('sign-in:ready')
})
