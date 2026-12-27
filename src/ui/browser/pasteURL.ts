import { useEffect, useState } from 'react'
import { current, get, present, request, toast } from '../store'
import { openBar, openURL } from './navigation'

export function usePasteURLHint(enabled: boolean) {
  const [change, setChange] = useState<number | null>(null)
  useEffect(() => {
    setChange(null)
    if (!enabled) return
    let cancelled = false
    void request('pasteURLHint', undefined).then(
      (value) => {
        if (!cancelled) setChange(value)
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [enabled])
  return enabled ? change : null
}

// Wait for an explicit choice. In particular, never put a detected
// address into the editable query, remote suggestions or command memory.
export async function pasteAndGo(change: number, background = false) {
  const state = get()
  const url = await request('pasteURL', { change }).catch(() => null)
  const next = get()
  if (
    !next.focused ||
    next.panel !== state.panel ||
    next.spaceId !== state.spaceId ||
    current(next).profile.id !== current(state).profile.id
  )
    return
  if (!url) {
    if (state.panel) present()
    openBar()
    toast('The copied link is no longer available.')
    return
  }
  openURL(url, { background, transition: 'typed' })
}
