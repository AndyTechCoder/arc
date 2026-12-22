import type { WebContents } from 'electron'

type Chat = 'hidden' | 'open' | 'closed'

// Runs in a separate world in the floating document. Match controls by
// their accessible labels. Never read chat text or transfer any nodes to
// the browser. The only possible operation is the site's own chat toggle.
function inspectChat(previous: Chat, press: boolean) {
  if (window !== top || window.origin !== 'https://meet.google.com') return
  const find = () => {
    const buttons = document.querySelectorAll<HTMLElement>(
      'button[aria-label], [role="button"][aria-label], [role="menuitem"][aria-label], button[data-tooltip], button[title]',
    )
    for (const control of buttons) {
      const label = (
        control.getAttribute('aria-label') ||
        control.dataset.tooltip ||
        control.title
      ).trim()
      const match =
        /^(?:(show|hide|open|close) )?(?:in-call messages|chat(?: with everyone| with all participants)?)(?: \([^)]{1,40}\))?$/i.exec(
          label,
        )
      if (
        !match ||
        control.closest(
          'a,form,[inert],[hidden],[aria-hidden=true],[aria-disabled=true],[contenteditable],[role=log]',
        ) ||
        control.matches(':disabled') ||
        !control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue
      const box = control.getBoundingClientRect()
      if (
        box.width <= 0 ||
        box.height <= 0 ||
        box.top >= innerHeight ||
        box.bottom <= 0 ||
        box.left >= innerWidth ||
        box.right <= 0
      )
        continue
      const open =
        /^(?:hide|close)$/i.test(match[1]) ||
        control.matches('[aria-pressed=true],[aria-expanded=true],[aria-checked=true]')
      return { control, state: open ? ('open' as const) : ('closed' as const) }
    }
    return undefined
  }
  if (press) {
    // An unsolicited state change between paint and click must not
    // reverse what the user asked for.
    const action = find()
    if (action && action.state === previous) action.control.click()
    return
  }
  return new Promise<Chat>((resolve) => {
    let timer: number | undefined
    const refresh = () => {
      timer = undefined
      const state = find()?.state ?? 'hidden'
      if (state === previous) return
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      resolve(state)
    }
    const schedule = () => {
      if (timer === undefined) timer = window.setTimeout(refresh, 90)
    }
    const observer = new MutationObserver(schedule)
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'aria-label',
        'title',
        'data-tooltip',
        'aria-expanded',
        'aria-pressed',
        'aria-checked',
        'aria-hidden',
        'aria-disabled',
        'hidden',
        'disabled',
        'inert',
        'role',
        'class',
        'style',
      ],
    })
    window.addEventListener('resize', schedule)
    refresh()
  })
}

export function watchMeetChat(child: WebContents, header: WebContents) {
  let state: Chat = 'hidden'
  const alive = () => !child.isDestroyed() && !header.isDestroyed()
  const run = (press: boolean) =>
    child.executeJavaScriptInIsolatedWorld(220, [
      {
        code: '(' + inspectChat.toString() + ')(' + JSON.stringify(state) + ',' + press + ')',
      },
    ])
  async function observe() {
    while (alive()) {
      const next = await run(false)
      if (!alive() || next === state || (next !== 'hidden' && next !== 'open' && next !== 'closed'))
        return
      state = next
      header.send('arc:meet-chat', state)
    }
  }
  void observe().catch(() => {})
  return () => {
    if (state !== 'hidden' && alive()) void run(true).catch(() => {})
  }
}
