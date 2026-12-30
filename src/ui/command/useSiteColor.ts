import { useEffect, useState } from 'react'
import { faviconColor, siteColor } from '../../shared/search'
import type { SiteSearch } from '../../shared/types'
import { sitePixels } from '../common/sitePixels'
import { request } from '../store'

// Start while the Tab hint is up, so the first frame of the scope can
// use the same color as its pill. Never fetch an engine or its favicon.
export function useSiteColor(profileId: string, site?: SiteSearch) {
  const builtIn = site && siteColor(site)
  const template = !builtIn && site?.template
  const [last, remember] = useState<{ profileId: string; template: string; color?: string }>()
  useEffect(() => {
    remember(undefined)
    if (!template) return
    let generation = 0
    async function read(template: string) {
      const current = ++generation
      const png = await request('siteSearchIcon', { profileId, template })
      if (current !== generation || !png) return
      const pixels = await sitePixels(png)
      const color = pixels && faviconColor(pixels)
      if (current === generation) remember({ profileId, template, color })
    }
    const refresh = () => {
      // Missing or damaged artwork keeps the Space accent.
      void read(template).catch(() => {})
    }
    refresh()
    const stop = window.arc.on('historyChanged', (changed) => {
      if (changed !== profileId) return
      remember(undefined)
      refresh()
    })
    return () => {
      generation++
      stop()
    }
  }, [profileId, template])
  return (
    builtIn ?? (last?.profileId === profileId && last.template === template ? last.color : undefined)
  )
}
