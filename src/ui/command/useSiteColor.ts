import { useEffect, useState } from 'react'
import { faviconColor, siteColor } from '../../shared/search'
import type { SiteSearch } from '../../shared/types'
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
      const color = await decode(png)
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

async function decode(png: string) {
  // Native page icons are 32 px PNGs. Some Arc imports are larger.
  if (!png.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg')) return
  const header = atob(png.slice(22, 54))
  const size = new DataView(Uint8Array.from(header, (c) => c.charCodeAt(0)).buffer)
  if (size.getUint32(16) > 512 || size.getUint32(20) > 512) return
  const image = new Image()
  image.src = png
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  if (!context) return
  context.drawImage(image, 0, 0, 32, 32)
  return faviconColor(context.getImageData(0, 0, 32, 32).data)
}
