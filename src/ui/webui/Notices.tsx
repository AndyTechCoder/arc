import type { Page } from '../../shared/types'
import { current, get, update, useUI } from '../store'
import { handleKey, finishSwitcher } from '../browser/actions'
import { FindBar, findInPage } from '../browser/FindBar'
import { changeActivePage, openURL } from '../browser/navigation'

// These are generated, script-free documents. The credits page retains its
// own native text selection, typography, scroll position and print layout.
function connect(frame: HTMLIFrameElement) {
  const doc = frame.contentDocument
  if (!doc) return
  const disclosures = [...doc.querySelectorAll<HTMLLabelElement>('label.show')]
  const all = disclosures[0]?.querySelector('input')
  function synchronizeLabels() {
    for (const label of disclosures) {
      const shown = !!(all?.checked || label.querySelector('input')?.checked)
      const title = label.getAttribute('aria-label')!.replace(/^(Show|Hide) /, '')
      label.setAttribute('aria-label', (shown ? 'Hide ' : 'Show ') + title)
      label.setAttribute('aria-expanded', String(shown))
    }
  }
  const id = frame.dataset.notices!
  function refreshSearch() {
    const find = get().find
    if (find?.pageId === id && find.query && current().page?.id === id) findInPage(undefined, find.query)
  }
  doc.addEventListener('change', () => {
    synchronizeLabels()
    refreshSearch()
  })
  doc.addEventListener('pointerdown', () => {
    const { tab, page } = current()
    if (page?.id !== id && tab?.pages.some((p) => p.id === id))
      update((s) => {
        const active = current(s).tab
        if (active?.id === tab.id) changeActivePage(s, active, id)
      })
  })
  refreshSearch()
  doc.addEventListener('keydown', (event) => {
    const current = doc.activeElement
    if ((event.key === 'Enter' || event.key === ' ') && current?.matches('label.show')) {
      event.preventDefault()
      ;(current as HTMLLabelElement).click()
      return
    }
    handleKey(event)
  })
  doc.addEventListener('keyup', (event) => {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) finishSwitcher(event.key)
  })
  const follow = (event: MouseEvent) => {
    const item = (event.target as Element | null)?.closest<HTMLAnchorElement>('a')
    if (!item) return
    event.preventDefault()
    if (event.button > 1 || !event.isTrusted) return
    if (item.id === 'print-link') {
      frame.contentWindow?.print()
      return
    }
    const url = item.dataset.url
    if (url && /^https?:\/\//i.test(url))
      openURL(url, { background: event.button === 1 || event.metaKey || event.ctrlKey })
  }
  doc.addEventListener('click', follow)
  doc.addEventListener('auxclick', follow)
}

export function Notices({ page }: { page: Page }) {
  const reload = useUI((s) => s.webUIHistory[page.id]?.reload)
  const chromium = page.url === 'arc://credits'
  return (
    <div style={{ position: 'relative', minHeight: 0, flex: 1, width: '100%' }}>
      <iframe
        key={page.url + (reload ?? '')}
        data-notices={page.id}
        title={chromium ? 'Credits' : 'Acknowledgements'}
        sandbox="allow-same-origin allow-modals"
        src={chromium ? './credits.html' : './acknowledgements.html'}
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
        onLoad={(e) => connect(e.currentTarget)}
      />
      <FindBar id={page.id} />
    </div>
  )
}
