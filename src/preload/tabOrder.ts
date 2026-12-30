import { sameOriginDocuments } from '../shared/sameOriginDocuments'

// Electron has no public setter for Chromium's tabs_to_links preference.
// Leave sequential navigation to Chromium (including positive tab order,
// radio groups, Shift–Tab and focus scopes). During that one default action,
// omit implicit links. Explicit focus targets and editing hosts keep their
// own keyboard behavior. No attributes or permanent styles change.
const style = `
  :is(a, area):any-link:not([tabindex], [contenteditable], :focus-within,
    :has(:is(input, button, select, textarea, iframe, [tabindex], [contenteditable]))) {
    interactivity: inert !important;
  }`

export function watchTabOrder(owner: Document, enabled: () => boolean) {
  owner.defaultView?.addEventListener('keydown', (event) => {
    if (
      enabled() ||
      !event.isTrusted ||
      event.defaultPrevented ||
      event.key !== 'Tab' ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing
    )
      return
    const reset: (() => void)[] = []
    function restore() {
      while (reset.length) reset.pop()!()
    }
    // Focus can leave the page or a frame can navigate during dispatch.
    window.setTimeout(restore, 0)
    let remaining = 32768
    let hosts = 256
    for (const doc of sameOriginDocuments()) {
      const view = doc.defaultView
      if (!view) continue
      const sheet = new view.CSSStyleSheet()
      sheet.replaceSync(style)
      const use = (scope: Document | ShadowRoot, depth: number) => {
        if (scope.querySelector('a[href], area[href]')) {
          scope.adoptedStyleSheets.push(sheet)
          reset.push(() => {
            const list = scope.adoptedStyleSheets
            const index = list.indexOf(sheet)
            if (index >= 0) list.splice(index, 1)
          })
        }
        // Open component trees have independent style scopes. Bound the
        // walk so a very large page cannot make a key press unresponsive.
        if (depth >= 32) return
        const walk = doc.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT)
        let item: Node | null
        while (hosts && remaining && (item = walk.nextNode())) {
          remaining--
          const shadow = (item as Element).shadowRoot
          if (!shadow) continue
          hosts--
          use(shadow, depth + 1)
        }
      }
      use(doc, 0)
      view.addEventListener('focus', restore, true)
      reset.push(() => view.removeEventListener('focus', restore, true))
    }
  })
}
