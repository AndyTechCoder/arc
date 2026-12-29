import { ipcRenderer } from 'electron'

window.addEventListener('DOMContentLoaded', () => {
  const name = document.querySelector<HTMLInputElement>('#username')!
  const password = document.querySelector<HTMLInputElement>('#password')!
  ipcRenderer.once('sign-in:origin', (_event, origin: string, retry: boolean, saved: boolean) => {
    document.getElementById('origin')!.textContent = origin
    document.getElementById('retry')!.hidden = !retry
    if (saved) {
      const choose = document.getElementById('saved')!
      choose.hidden = false
      choose.addEventListener('click', (event) => {
        if (!event.isTrusted) return
        name.value = ''
        password.value = ''
        ipcRenderer.send('sign-in:done', undefined, undefined, 'saved')
      })
    }
    name.focus()
    document.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!event.isTrusted) return
      ipcRenderer.send('sign-in:done', name.value, password.value)
      name.value = ''
      password.value = ''
    })
    const cancel = () => ipcRenderer.send('sign-in:done')
    window.addEventListener('keydown', (event) => {
      if (event.isComposing || event.key !== 'Escape') return
      event.preventDefault()
      cancel()
    })
    document.querySelector('#cancel')!.addEventListener('click', cancel)
  })
  ipcRenderer.send('sign-in:ready')
})
