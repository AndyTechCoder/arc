import { useEffect, useReducer } from 'react'
import { automaticPicture } from '../../shared/picture'
import type { SitePreferences } from '../../shared/types'

// A video or a Site Control Center can stay open across midnight. Arm a
// timer only for a temporary choice and recheck when the Mac wakes up.
export function useAutomaticPicture(site?: SitePreferences) {
  const [, refresh] = useReducer((tick: number) => tick + 1, 0)
  const status = automaticPicture(site)
  const until = site?.picturePausedUntil
  useEffect(() => {
    if (status !== 'paused' || !until) return
    let id: number
    const check = () => {
      clearTimeout(id)
      const remaining = until - Date.now()
      if (remaining <= 0) refresh()
      else id = window.setTimeout(check, Math.min(remaining, 3_600_000))
    }
    check()
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(id)
      window.removeEventListener('focus', check)
    }
  }, [status, until])
  return status
}
