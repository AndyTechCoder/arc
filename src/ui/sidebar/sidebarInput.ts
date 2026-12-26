import { useLayoutEffect, type RefObject } from 'react'
import { SidebarWheel } from '../../shared/paging'
import { markSidebarSwipe } from '../browser/historySwipe'
import { focusContent, moveSpace } from '../browser/navigation'
import { get, request, showLibrary, followsSpace } from '../store'

// AppKit distinguishes mouse lines from precise scrolling and reports
// whether the device inverts them. The DOM exposes neither distinction.
export function useSidebarArea(
  root: RefObject<HTMLElement | null>,
  column: 'library' | 'sidebar' | 'floating' | undefined,
) {
  useLayoutEffect(() => {
    if (get().platform !== 'darwin') return
    const area =
      column && root.current?.querySelector<HTMLElement>(column === 'library' ? '.library' : '.sidebar')
    if (!area) {
      void request('sidebarArea', undefined)
      return
    }
    const measure = () => {
      void request('sidebarArea', {
        x: area.offsetLeft,
        y: area.offsetTop,
        width: area.offsetWidth,
        height: area.offsetHeight,
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    measure()
    return () => observer.disconnect()
  }, [root, column])
}

function overSidebar(el: Element | null) {
  const s = get()
  return (
    s.focused &&
    !s.intro &&
    !s.sheet &&
    !s.drag &&
    !s.mediaFullscreen &&
    !s.editing &&
    (!s.panel || s.panel.kind === 'theme' || followsSpace(s)) &&
    !!el?.closest('.sidebar,.library') &&
    !el.closest('.media-layer,.dragging-space')
  )
}

export function stepSidebar(direction: number) {
  const s = get()
  if (s.library) {
    if (direction > 0) {
      showLibrary()
      focusContent()
    }
    return
  }
  moveSpace(Math.sign(direction), false)
}

export function observeSidebarInput(app: HTMLElement, tracking: () => boolean) {
  const wheel = new SidebarWheel()
  function lines(target: Element, amount: number, time: number) {
    if (tracking()) return
    const dots = target.closest('.space-dots')
    if (dots && dots.scrollWidth > dots.clientWidth) {
      dots.scrollLeft += amount * 10
      return
    }
    if (get().library === 'spaces') {
      const strip = app.querySelector('.manager')
      if (strip && strip.scrollWidth > strip.clientWidth) {
        if (!target.closest('.manager-viewport')) return
        if (amount < 0 || strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1) {
          strip.scrollLeft += amount * 10
          return
        }
      }
    }
    const direction = wheel.add(amount, time)
    if (direction) {
      markSidebarSwipe()
      stepSidebar(direction)
    }
  }
  function button(e: MouseEvent) {
    if ((e.button !== 3 && e.button !== 4) || !(e.target instanceof Element) || !overSidebar(e.target))
      return
    e.preventDefault()
    if (e.type === 'mouseup' && !tracking()) stepSidebar(e.button === 3 ? -1 : 1)
  }
  const stop = window.arc.on('sidebarInput', ({ type, x, y, amount, time }) => {
    if (tracking()) return
    let target = document.elementFromPoint(x, y)
    if (target?.matches('.theme-layer') && get().panel?.kind === 'theme')
      target = document.elementsFromPoint(x, y).find((el) => el.closest('.sidebar,.library')) ?? null
    if (!target || !overSidebar(target)) return
    if (type === 'button') stepSidebar(amount)
    else lines(target, amount, time)
  })
  app.addEventListener('mousedown', button, true)
  app.addEventListener('mouseup', button, true)
  return {
    lines,
    stop() {
      stop()
      app.removeEventListener('mousedown', button, true)
      app.removeEventListener('mouseup', button, true)
    },
  }
}
