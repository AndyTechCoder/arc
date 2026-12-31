import { useLayoutEffect, useMemo, useRef } from 'react'
import { activeBoost } from '../../shared/boost'
import { removeZoom, zoomExceptions, zoomLabel } from '../../shared/pageZoom'
import type { Profile } from '../../shared/types'
import { webURL } from '../../shared/webURL'
import { patchWorkspace, useUI } from '../store'
import { SiteIcon } from './SettingsIcons'
import { SiteListIcon } from './SiteListControls'

export function ZoomLevels({ profile }: { profile: Profile }) {
  const boosts = useUI((s) => (s.data.settings.boosts ? s.data.boosts : undefined))
  const sites = useMemo(() => zoomExceptions(profile, boosts), [profile, boosts])
  const origins = useMemo(() => {
    const icons = new Map<string, string>()
    for (const [origin, settings] of Object.entries(profile.sites)) {
      if (settings.zoom === undefined) continue
      const host = webURL(origin)?.hostname
      if (host && (!icons.has(host) || origin.startsWith('https:'))) icons.set(host, origin)
    }
    return icons
  }, [profile.sites])
  const list = useRef<HTMLDivElement>(null)
  const removed = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const index = removed.current
    if (index === undefined || !list.current) return
    removed.current = undefined
    const buttons = list.current.querySelectorAll<HTMLButtonElement>('.ws-round')
    const next =
      buttons[Math.min(index, buttons.length - 1)] ??
      list.current.closest('article')?.querySelector<HTMLButtonElement>('.ws-up')
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  }, [sites])
  return (
    <>
      <span className="ws-explanation">You can set how much you zoom in or out on certain websites</span>
      <div className="ws-zoom-levels ws-saved-sites" ref={list}>
        {!sites.length && (
          <span className="ws-zoom-empty" role="status">
            No sites have been zoomed in or out
          </span>
        )}
        {sites.map(({ host, factor }, index) => (
          <div className="ws-row" key={host}>
            <SiteListIcon profileId={profile.id} site={origins.get(host)} />
            <bdi dir="ltr" className="ws-name truncate" title={host}>
              {host}
            </bdi>
            <span className="ws-zoom-value">{zoomLabel(factor)}</span>
            <button
              className="ws-round"
              aria-label={'Remove zoom level for ' + host}
              title="Remove zoom level"
              onClick={() => {
                removed.current = index
                patchWorkspace((data) => {
                  const p = data.profiles.find((item) => item.id === profile.id)
                  if (p) removeZoom(p, host, activeBoost(data, profile.id, 'https://' + host))
                })
              }}
            >
              <SiteIcon name="images:clear" />
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
