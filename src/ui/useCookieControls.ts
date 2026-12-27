import { useEffect, useRef, useState } from 'react'
import { request } from './store'
import type { CookieControls } from '../shared/bridge'

export function useCookieControls() {
  const [state, set] = useState<CookieControls>()
  const [error, fail] = useState('')
  const [pending, choose] = useState<boolean>()
  const saving = pending !== undefined
  const revision = useRef(0)
  useEffect(() => {
    const initial = ++revision.current
    const stop = window.arc.on('cookieControlsChanged', (value) => {
      ++revision.current
      fail('')
      set(value)
    })
    void request('cookieControls', undefined).then(
      (value) => {
        if (revision.current === initial) set(value)
      },
      () => {
        if (revision.current === initial) fail('Couldn’t read this setting.')
      },
    )
    return () => {
      ++revision.current
      stop()
    }
  }, [])
  async function change(blocked: boolean) {
    if (!state || state.managed || saving || state.blocked === blocked) return
    choose(blocked)
    const start = revision.current
    try {
      const value = await request('cookieControls', blocked)
      // A newer change in another window must win over the reply.
      if (start === revision.current) {
        set(value)
        fail('')
      }
    } catch {
      if (start === revision.current) fail('Couldn’t save this setting. Try again.')
    } finally {
      choose(undefined)
    }
  }
  return { state, error, saving, change, pending }
}
