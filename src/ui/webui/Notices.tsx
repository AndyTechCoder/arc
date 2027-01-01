import { useLayoutEffect, useRef } from 'react'
import { webUIEntry } from '../../shared/webUI'
import { directory, paintInfo, versionInfo } from './information'
import type { Page } from '../../shared/types'
import { current, get, notifyError, update, useUI } from '../store'
import { handleKey, finishSwitcher } from '../browser/actions'
import { FindBar, findInPage } from '../browser/FindBar'
import { changeActivePage, openURL } from '../browser/navigation'

// These are generated, script-free documents. The credits page retains its
// own native text selection, typography, scroll position and print layout.
async function connect(frame: HTMLIFrameElement, page: Page) {
  const doc = frame.contentDocument
  if (!doc) return
  if (page.url === 'arc://version' || page.url === 'arc://chrome-urls') {
    doc.title = frame.title
    if (page.url === 'arc://version') await versionInfo(doc)
    else directory(doc, page)
    if (doc !== frame.contentDocument) return
    const {
      data: { settings },
      dark,
    } = get()
    paintInfo(doc, settings.appearance === 'auto' ? dark : settings.appearance === 'dark', settings.icon)
  }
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
  function activate() {
    if (!frame.closest('.page-frame.visible')) return
    const { tab, page } = current()
    if (page?.id !== id && tab?.pages.some((p) => p.id === id))
      update((s) => {
        const active = current(s).tab
        if (active?.id === tab.id) changeActivePage(s, active, id)
      })
  }
  // Focus events on license controls and links do not bubble out of
  // the child document. Menu actions still belong to that split pane.
  doc.addEventListener('focusin', activate)
  doc.addEventListener('pointerdown', activate)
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
    if (!item || event.defaultPrevented) return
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
  const frame = useRef<HTMLIFrameElement>(null)
  const info = page.url === 'arc://version' || page.url === 'arc://chrome-urls'
  const icon = useUI((s) => s.data.settings.icon)
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const profile = useUI((s) => (page.url === 'arc://version' ? current(s).profile.id : ''))
  useLayoutEffect(() => {
    const doc = frame.current?.contentDocument
    if (info && doc) paintInfo(doc, dark, icon)
  }, [info, dark, icon])
  return (
    <div style={{ position: 'relative', minHeight: 0, flex: 1, width: '100%' }}>
      <iframe
        ref={frame}
        key={page.url + profile + (reload ?? '')}
        data-notices={page.id}
        title={webUIEntry(page.url)?.title}
        sandbox="allow-same-origin allow-modals"
        src={
          info
            ? './information.html'
            : page.url === 'arc://credits'
              ? './credits.html'
              : './acknowledgements.html'
        }
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
        onLoad={(e) => void connect(e.currentTarget, page).catch(notifyError)}
      />
      <FindBar id={page.id} />
    </div>
  )
}
