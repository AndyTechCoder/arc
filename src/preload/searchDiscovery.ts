import { ipcRenderer } from 'electron'
import {
  DESCRIPTION_LIMIT,
  DESCRIPTION_TYPE,
  descriptionURL,
  searchHomepage,
} from '../shared/searchDiscovery'

let checked = false
if (window === window.top && window.isSecureContext && location.protocol === 'https:') {
  ipcRenderer.on('arc:check-search', () => {
    if (checked || document.readyState === 'loading' || document.contentType !== 'text/html') return
    const site = searchHomepage(location.href)
    if (!site || !document.head) return
    checked = true
    for (const element of document.head.querySelectorAll<HTMLLinkElement>(
      'link[rel~="search" i][href]',
    )) {
      if (element.type.toLowerCase().trim() !== DESCRIPTION_TYPE) continue
      const href = descriptionURL(site.origin, element.href)
      if (!href) continue
      void read(href).catch(() => {})
      break
    }
  })
}

async function read(href: string) {
  const token: unknown = await ipcRenderer.invoke('arc:search-link', href)
  if (typeof token !== 'string') return
  const stop = new AbortController()
  const cancel = () => stop.abort()
  const timer = setTimeout(cancel, 4000)
  window.addEventListener('pagehide', cancel, { once: true })
  try {
    const response = await fetch(href, {
      mode: 'same-origin',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal: stop.signal,
    })
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (
      response.status !== 200 ||
      response.redirected ||
      response.url !== href ||
      !response.body ||
      !type ||
      ![DESCRIPTION_TYPE, 'application/xml', 'text/xml'].includes(type) ||
      Number(response.headers.get('content-length')) > DESCRIPTION_LIMIT
    )
      return
    // Limit decoded bytes as well. A server may compress its response
    // or stream the document without providing a Content-Length.
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0
    let xml = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > DESCRIPTION_LIMIT) return
      xml += decoder.decode(value, { stream: true })
    }
    xml += decoder.decode()
    if (!stop.signal.aborted) ipcRenderer.send('arc:search-description', token, xml)
  } finally {
    clearTimeout(timer)
    window.removeEventListener('pagehide', cancel)
    cancel()
  }
}
