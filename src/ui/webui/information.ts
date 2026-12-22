import type { Page } from '../../shared/types'
import { browserPages, webUIEntry } from '../../shared/webUI'
import { openURL, openWebUI } from '../browser/navigation'
import { copyText } from '../browser/actions'
import { request } from '../store'

export function directory(doc: Document, page: Page) {
  const root = doc.getElementById('directory')!
  root.hidden = false
  const list = root.querySelector('ul')!
  for (const host of browserPages) {
    const row = doc.createElement('li')
    const url = 'arc://' + host
    if (url === page.url || webUIEntry(url)?.url === page.url) row.textContent = url
    else {
      const link = doc.createElement('a')
      link.href = url
      link.textContent = url
      function activate(e: MouseEvent) {
        e.preventDefault()
        if (e.button > 1 || !e.isTrusted) return
        const background = e.button === 1 || e.metaKey || e.ctrlKey
        if (!background && webUIEntry(url)) openWebUI(page, url)
        else openURL(url, { background })
      }
      link.addEventListener('click', activate)
      link.addEventListener('auxclick', activate)
      row.append(link)
    }
    list.append(row)
  }
}

export function paintInfo(doc: Document, dark: boolean, icon: number) {
  doc.documentElement.dataset.dark = String(dark)
  if (doc.getElementById('version')?.hidden === false) {
    const image = doc.querySelector('img')!
    image.src = Number.isInteger(icon) && icon >= 1 && icon <= 6 ? 'icon-' + icon + '.png' : 'icon.png'
  }
}

export async function versionInfo(doc: Document) {
  const info = await request('browserInfo', undefined)
  if (!doc.defaultView) return
  const owner = doc.getElementById('version')!
  const table = owner.querySelector('tbody')!
  const number = info.version + ' (Developer Build) (' + info.architecture + ')'
  const output = doc.getElementById('number')!
  output.textContent = number
  owner.querySelector('button')!.addEventListener('click', async (event) => {
    if (!event.isTrusted) return
    const status = doc.getElementById('announce')!
    status.textContent = ''
    if (await copyText(number, 'Copied version string to clipboard'))
      status.textContent = 'Copied version string to clipboard'
  })
  const values = [
    ['Revision', info.revision],
    ['OS', info.system],
    ['Chromium', info.engine],
    ['Electron', info.electron],
    ['JavaScript', info.javascript],
    ['User Agent', info.userAgent],
    ['Executable Path', info.executable],
    ['Profile Path', info.profilePath],
  ]
  for (const [label, value] of values) {
    if (!value || !label) continue
    const row = table.insertRow()
    const title = doc.createElement('th')
    title.scope = 'row'
    title.textContent = label
    row.append(title)
    row.insertCell().textContent = value
  }
  owner.hidden = false
}
