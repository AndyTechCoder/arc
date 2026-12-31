import { useEffect, useState } from 'react'
import type { ExtensionView } from '../../shared/bridge'
import { notifyError, request } from '../store'

export function useExtensionViews(profileId: string, enabled: boolean) {
  const [views, show] = useState<Map<string, ExtensionView[]>>(new Map())
  useEffect(() => {
    if (!enabled) {
      show((previous) => (previous.size ? new Map() : previous))
      return
    }
    let sequence = 0
    const refresh = async () => {
      const ticket = ++sequence
      try {
        const current = await request('extensionViews', { profileId })
        if (ticket !== sequence) return
        const next = new Map<string, ExtensionView[]>()
        for (const view of current) {
          const list = next.get(view.id)
          if (list) list.push(view)
          else next.set(view.id, [view])
        }
        show(next)
      } catch {
        if (ticket === sequence) show(new Map())
      }
    }
    const off = window.arc.on('extensionViewsChanged', (id) => {
      if (id === profileId) void refresh()
    })
    void refresh()
    return () => {
      sequence++
      off()
    }
  }, [profileId, enabled])
  return views
}

type InspectProps = { profileId: string; view: ExtensionView; comma?: boolean; index?: number }
export function InspectView({ profileId, view, comma, index }: InspectProps) {
  const { id, key, kind, path } = view
  const context = { tab: 'tab', panel: 'side panel', popup: 'popup', options: 'options window' }[kind]
  return (
    <button
      type="button"
      className="ex-inspect"
      title={path}
      aria-label={'Inspect ' + path + ' in ' + context + (index === undefined ? '' : ' ' + (index + 1))}
      onClick={() =>
        void request('extensionViews', { profileId, inspect: { id, key } }).catch(notifyError)
      }
    >
      <bdi dir="ltr">{path}</bdi>
      {comma ? ',' : ''}
    </button>
  )
}
