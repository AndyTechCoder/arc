import { useEffect, useRef, type CSSProperties } from 'react'
import { toolbarPalette } from '../../shared/toolbar'
import { get, liveViews, pageById, request, update } from '../store'

type DocumentRef = { view: Electron.WebviewTag }
// Each dom-ready notification owns one sample. Do not recolor the toolbar
// on scroll, in-page navigation, another visit to this tab, or a resize.
export function useToolbarSample(id: string, doc: DocumentRef | undefined, ready: boolean) {
  const finished = useRef<DocumentRef | undefined>(undefined)
  useEffect(() => {
    if (!ready || !doc || doc === finished.current) return
    const { view } = doc
    let cancelled = false,
      raf = 0,
      timer = 0
    const valid = () =>
      !cancelled && view.isConnected && view === liveViews.get(id) && !get().awake[id]?.loading
    async function read(attempt = 0) {
      if (!valid()) return
      const guest = get().awake[id]?.guestId
      if (!guest) return
      const color = await request('toolbarColor', {
        id: guest,
        dark: !!get().awake[id]?.darkCanvas,
      }).catch(() => undefined)
      if (!valid() || guest !== get().awake[id]?.guestId) return
      if (!color) {
        if (attempt < 4) timer = window.setTimeout(() => read(attempt + 1), 45 * (attempt + 1))
        return
      }
      finished.current = doc
      update((d) => {
        const page = pageById(d, id)
        if (page) page.toolbarColor = color
      })
    }
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => void read())
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [doc, id, ready])
}

export function toolbarStyle(color: string | undefined, darkCanvas: boolean): CSSProperties {
  const { fill, dark } = toolbarPalette(color, darkCanvas)
  return {
    backgroundColor: fill,
    '--rgb': dark ? '255 255 255' : '0 0 0',
    '--ui': dark ? '#f7f7f9' : '#151518',
    '--bar-hover': dark ? 0.1 : 0.05,
    '--bar-accent': dark ? 'var(--tone-light)' : 'var(--tone-deep)',
  } as CSSProperties
}
