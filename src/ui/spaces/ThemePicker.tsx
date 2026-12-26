import { useLayoutEffect, useState } from 'react'
import { uid } from '../../shared/workspace'
import { THEMES } from '../../shared/themes'
import { pulse } from '../common/haptics'
import { hidePanel, organize, request, update, useUI } from '../store'
import { ThemeSurface, type ThemeCardProps } from './ThemeSurface'

export function ThemeCard(props: ThemeCardProps) {
  const appearance = useUI((s) => s.data.settings.appearance)
  const savedPage = useUI((s) => s.data.settings.themePresetPage)
  const dark = useUI((s) => s.dark)
  const animations = useUI((s) => s.data.settings.animations)
  return (
    <ThemeSurface
      {...props}
      appearance={appearance}
      savedPage={savedPage}
      dark={dark}
      animations={animations}
      appearanceChanged={(id) =>
        update((s) => {
          s.data.settings.appearance = id
        })
      }
      pageChanged={(page) =>
        update((s) => {
          s.data.settings.themePresetPage = page
        })
      }
      tick={() => pulse('theme')}
    />
  )
}

export function ThemePicker({ id, navigating }: { id: string; navigating: boolean }) {
  const s = useUI()
  const space = s.data.spaces.find((v) => v.id === id)
  const initial = space?.theme ?? THEMES.Lilac
  const [token] = useState(uid)
  const [inline, fallback] = useState(false)
  const { x = 0, y = 0, width = 0 } = s.anchor ?? {}
  // A Library brush supplies the card width. The sidebar menu and
  // keyboard command use the existing editor attached to the window.
  const detached = width > 0 && !inline && !!space && s.options.mode === 'browser'
  const dismiss = () => void request('themePanel', { kind: 'dismiss', token }).catch(close)
  useLayoutEffect(() => {
    if (!detached) return
    let mounted = true
    const unsubscribe = window.arc.on('themePanel', (edit) => {
      if (edit.token !== token) return
      if (edit.kind === 'done') return close()
      update((d) => {
        if (d.panel?.kind !== 'theme' || d.panel.spaceId !== id) return
        if (edit.kind === 'theme') d.themePreview = edit.value
        if (edit.kind === 'appearance') d.data.settings.appearance = edit.value
        if (edit.kind === 'page') d.data.settings.themePresetPage = edit.value
      })
    })
    void request('themePanel', { kind: 'open', token, space: id, right: x, width, y })
      .catch(() => false)
      .then((shown) => {
        if (mounted && !shown) fallback(true)
      })
    return () => {
      mounted = false
      unsubscribe()
      void request('themePanel', { kind: 'dispose', token }).catch(() => {})
    }
  }, [token, detached, id, x, y, width])
  useLayoutEffect(() => {
    if (detached && navigating) dismiss()
  }, [navigating, detached])
  function close() {
    organize('Change Theme', (s) => {
      if (s.panel?.kind === 'theme' && s.panel.spaceId === id) hidePanel(s)
    })
  }
  if (detached) return <div className="dismiss-layer theme-layer" onMouseDown={dismiss} />
  return (
    <ThemeCard
      value={s.themePreview ?? initial}
      change={(next) =>
        update((d) => {
          d.themePreview = next
        })
      }
      onClose={close}
      navigating={navigating}
      x={s.anchor?.x ?? (s.layout.sidebarHidden ? 7 : s.layout.sidebarWidth)}
      y={s.anchor?.y ?? 168}
    />
  )
}
