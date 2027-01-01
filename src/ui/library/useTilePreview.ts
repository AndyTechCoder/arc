import { useEffect, useRef, useState } from 'react'

// Keep every button in the two-column grid for keyboard traversal, focus
// restoration and accurate scroll geometry. Only the artwork near the
// viewport should allocate a canvas, image decoder or movie player.
const watches = new WeakMap<Element, (visible: boolean) => void>()
const observers = new WeakMap<Element, IntersectionObserver>()
export function useTilePreview(defer: boolean) {
  const button = useRef<HTMLButtonElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const tile = button.current
    if (!defer || !tile) return
    const box = tile.closest('.library-scroll')
    if (!box) return
    let observer = observers.get(box)
    if (!observer) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) watches.get(entry.target)?.(entry.isIntersecting)
        },
        { root: box, rootMargin: '280px 0px' },
      )
      observers.set(box, observer)
    }
    watches.set(tile, setNear)
    observer.observe(tile)
    return () => {
      observer.unobserve(tile)
      watches.delete(tile)
    }
  }, [defer])
  return { button, visible: !defer || near }
}
