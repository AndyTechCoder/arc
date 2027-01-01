import { ipcRenderer } from 'electron'

// Navigation API events identify the control that actually initiated a
// navigation, even after script changes or a programmatic form submit.
// Only send the action and whether it appends an entry. Do not copy
// addresses, targets, form data or control contents to the browser.
function action(event: NavigateEvent) {
  if (
    event.downloadRequest !== null ||
    (event.navigationType !== 'push' && event.navigationType !== 'replace')
  )
    return
  const source = event.sourceElement
  if (
    source instanceof HTMLFormElement ||
    (source instanceof HTMLButtonElement && source.type === 'submit') ||
    (source instanceof HTMLInputElement && ['submit', 'image'].includes(source.type))
  )
    return 'form_submit'
  if (event.navigationType === 'replace' && (!event.destination.sameDocument || event.hashChange))
    return 'client_redirect'
  if (event.hashChange || source instanceof HTMLAnchorElement || source instanceof HTMLAreaElement)
    return 'link'
  return undefined
}

if (window === window.top && /^https?:$/.test(location.protocol) && window.navigation) {
  let latest: AbortSignal | undefined
  window.navigation.addEventListener('navigate', (event) => {
    if (!event.isTrusted) return
    const { signal } = event
    const cause = !event.defaultPrevented && action(event)
    const push =
      !event.defaultPrevented && event.downloadRequest === null && event.navigationType === 'push'
    if (cause || push || latest) ipcRenderer.send('arc:navigation-cause', cause || null, push)
    latest = cause || push ? signal : undefined
    if (latest)
      latest.addEventListener(
        'abort',
        () => {
          if (latest !== signal) return
          latest = undefined
          ipcRenderer.send('arc:navigation-cause', null)
        },
        { once: true },
      )
  })
}
