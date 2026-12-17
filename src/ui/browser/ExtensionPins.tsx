import { useLayoutEffect, useRef, useState } from 'react'
import { useActionIcons } from './ExtensionIcon'
import type { ExtensionInfo } from '../../shared/bridge'
import type { Profile } from '../../shared/types'
import { extensionGrid, toolbarPinLimit } from '../../shared/sidebar'
import { IconButton } from '../common/Controls'
import { current, request, useUI, usesToolbar } from '../store'
import { useExtensions } from './Utility'
import { orderedExtensions, pinExtension, runExtension } from './site'

function Pins({
  profile,
  items,
  side = false,
  tabId,
}: {
  profile: Profile
  items: ExtensionInfo[]
  side?: boolean
  tabId?: number
}) {
  const size = side ? 18 : 16
  const icon = useActionIcons(profile.id, !!items.length, tabId)
  return items.map((item) => (
    <IconButton
      label={item.name}
      data-tip={undefined}
      className="extension-pin"
      key={item.id}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void request('menu', {
          items: [
            { id: 'unpin', label: side ? 'Unpin Extension' : 'Unpin from Toolbar' },
            { id: 'extensions', label: 'Manage Extensions…' },
          ],
        }).then((action) => {
          if (action === 'unpin') pinExtension(profile.id, item.id)
          else if (action === 'extensions') void request('command', { id: action })
        })
      }}
      onClick={(e) => runExtension(profile.id, item, e.currentTarget, tabId)}
    >
      {icon(item, size)}
    </IconButton>
  ))
}
function usePins(profile: Profile, enabled = true) {
  const { items } = useExtensions(profile.id, enabled)
  return enabled
    ? orderedExtensions(profile, items).filter((e) => profile.pinnedExtensions?.includes(e.id))
    : []
}

export function useSidebarPins(profile: Profile) {
  const s = useUI()
  const [width, measure] = useState(innerWidth)
  const enabled = !!profile.pinnedExtensions?.length && !usesToolbar(s) && s.options.mode === 'browser'
  const items = usePins(profile, enabled)
  useLayoutEffect(() => {
    if (!enabled) return
    const resize = () => measure(innerWidth)
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [enabled])
  if (!items.length) return {}
  const layout = extensionGrid(Math.min(s.layout.sidebarWidth, width / 2), items.length)
  const pins = <Pins profile={profile} items={items} tabId={current(s).status?.guestId} side />
  if (!layout) return { inline: pins, count: items.length }
  return {
    grid: (
      <div
        className="extension-grid"
        role="group"
        aria-label="Pinned Extensions"
        style={{ gridTemplateColumns: 'repeat(' + layout.columns + ',minmax(0,1fr))' }}
      >
        {pins}
      </div>
    ),
  }
}

export function ToolbarPins({ profile, tabId }: { profile: Profile; tabId?: number }) {
  const items = usePins(profile)
  const bar = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(0)
  useLayoutEffect(() => {
    const node = bar.current!
    const toolbar = node.closest<HTMLElement>('.page-toolbar')
    if (!toolbar) return
    const dev = toolbar.classList.contains('dev-toolbar')
    const parent = node.parentElement!
    const address = toolbar.querySelector<HTMLElement>('.toolbar-address,.dev-field')
    function measure() {
      if (!toolbar || !node.isConnected) return
      const controls = Array.from(parent.children).filter(
        (c) => c !== node && c !== address && c.getClientRects().length > 0,
      )
      let used = 0
      for (const c of controls) {
        const style = getComputedStyle(c)
        used +=
          c.getBoundingClientRect().width + parseFloat(style.marginLeft) + parseFloat(style.marginRight)
      }
      const total = toolbar.clientWidth
      const n = dev
        ? Math.floor((total - 10 - used - 140) / 28)
        : toolbarPinLimit(total, address?.offsetWidth ?? 0, used + Math.max(0, controls.length - 1) * 4)
      setLimit(Math.max(0, n))
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(toolbar)
    for (const el of parent.children) if (el !== node) resize.observe(el)
    if (address) resize.observe(address)
    const mutate = new MutationObserver(measure)
    mutate.observe(parent, { childList: true })
    return () => {
      resize.disconnect()
      mutate.disconnect()
    }
  }, [])
  const visible = limit ? items.slice(-limit) : []
  return (
    <div className="bar-pins" ref={bar} role="group" aria-label="Pinned Extensions">
      <Pins profile={profile} items={visible} tabId={tabId} />
    </div>
  )
}
