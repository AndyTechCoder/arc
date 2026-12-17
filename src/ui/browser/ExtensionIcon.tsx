import { useEffect, useState } from 'react'
import { Puzzle } from 'lucide-react'
import {
  actionColor,
  extensionBadge,
  tabAction,
  type ExtensionAction,
} from '../../shared/extensionActions'
import type { ExtensionInfo } from '../../shared/bridge'

export function useActionIcons(profileId: string, enabled: boolean, tabId?: number) {
  const [group, show] = useState<{ profileId: string; entries: ExtensionAction[] }>()
  useEffect(() => {
    if (!enabled) return
    return window.arc.watchExtensionActions(profileId, (entries) => show({ profileId, entries }))
  }, [profileId, enabled])
  return (item: ExtensionInfo, size: number) => {
    const action =
      group?.profileId === profileId ? group.entries.find((e) => e.id === item.id) : undefined
    return <ExtensionIcon item={item} size={size} action={action} profileId={profileId} tabId={tabId} />
  }
}

function ExtensionIcon({
  item,
  profileId,
  size,
  tabId,
  action,
}: {
  item: ExtensionInfo
  profileId: string
  size: number
  tabId?: number
  action?: ExtensionAction
}) {
  const [failed, fail] = useState<string>()
  const info = action && tabAction(action, tabId)
  const modified = info?.iconModified
  const dynamic =
    modified && Number.isFinite(modified)
      ? 'crx://extension-icon/' +
        item.id +
        '/32/2?' +
        new URLSearchParams({
          tabId: String(tabId ?? -1),
          partition: 'persist:arc-' + profileId,
          t: String(modified),
        })
      : undefined
  const src = dynamic && failed !== dynamic ? dynamic : item.icon
  const text = info?.text
  const badge = text && typeof text === 'string' ? extensionBadge(text, size) : undefined
  const color = actionColor(info?.color)
  // Punch out the half-point rim so the surface beneath the icon shows through.
  let clipPath: string | undefined
  if (badge) {
    const { left, top, width } = badge
    const r = left + width + 0.5
    const l = left - 0.5
    const y = top - 0.5
    clipPath =
      'path(evenodd,"M0 0H' +
      size +
      'V' +
      size +
      'H0Z M' +
      (l + 2) +
      ' ' +
      y +
      'H' +
      (r - 2) +
      'q2 0 2 2v4q0 2-2 2H' +
      (l + 2) +
      'q-2 0-2-2v-4q0-2 2-2Z")'
  }
  return (
    <span className="action-icon" style={{ width: size, height: size }} aria-hidden="true">
      {src ? (
        <img
          src={src}
          width={size}
          height={size}
          alt=""
          style={{ clipPath }}
          onError={() => fail(src)}
        />
      ) : (
        <Puzzle size={size} style={{ clipPath }} />
      )}
      {badge && (
        <span
          className="action-badge"
          style={{
            width: badge.width,
            left: badge.left,
            top: badge.top,
            backgroundColor: color,
            color: color && CSS.supports('color', color) ? 'contrast-color(' + color + ')' : undefined,
          }}
        >
          {badge.text}
        </span>
      )}
    </span>
  )
}
