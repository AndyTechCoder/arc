import { useEffect } from 'react'
import { previewTarget } from '../../shared/appPreview'
import { recentService } from '../../shared/preview'
import { sidebarPull } from '../../shared/pulls'
import { activePage } from '../../shared/workspace'
import { current, dismiss, get, present, update, type Panel } from '../store'
import { trackingSidebarSwipe } from '../browser/historySwipe'
import { focusContent } from '../browser/navigation'

function preview(panel = get().panel) {
  return panel?.kind === 'folder' ||
    panel?.kind === 'appPreview' ||
    panel?.kind === 'recentPages' ||
    panel?.kind === 'pull'
    ? panel
    : undefined
}

function candidate(row: HTMLElement): Panel | undefined {
  const s = get()
  if (s.library || trackingSidebarSwipe()) return
  const id = row.dataset.item
  if (!id || (s.panel && !preview()) || !s.focused || s.drag || s.editing || s.find || s.multi.length)
    return
  const item = s.data.items[id]
  if (item?.kind === 'folder') {
    if (s.data.settings.folderPreview && item.children.length && !(s.layout.folders[id] ?? item.open))
      return { kind: 'folder', id, hover: true }
  } else if (
    item?.kind === 'tab' &&
    s.data.settings.folderPreview &&
    sidebarPull(s.data, item, current(s).profile.id)
  ) {
    return { kind: 'pull', id }
  } else if (item?.kind === 'tab' && current(s).tab?.id !== id) {
    if (s.options.mode === 'browser') {
      const source = previewTarget(s.data, s.spaceId, { id, profileId: current(s).profile.id })?.source
      if (
        source &&
        (source.kind === 'mail' || (item.calendar?.enabled !== false && item.calendar?.hover !== false))
      )
        return { kind: 'appPreview', id }
    }
    if (!s.data.settings.recentPreview) return
    const page = activePage(item)
    const service = page.home && recentService(page.home.url)
    if (service) return { kind: 'recentPages', id, service }
  }
  return undefined
}

function exit(restore = false) {
  if (!preview()) return
  const shouldFocus = restore && document.activeElement?.closest('.tab-preview')
  update((s) => {
    s.panel = undefined
    s.anchor = undefined
    if (s.edge && !document.querySelector('.sidebar:hover')) s.edge = false
  })
  if (shouldFocus) focusContent()
}

// One timer follows the pointer across the whole sidebar, including the
// children and disclosure controls of a row. No modal backdrop catches
// the next click on the page or on a neighboring row.
export function usePreviewHover() {
  useEffect(() => {
    let row: HTMLElement | undefined
    let enter: number | undefined
    let leave: number | undefined
    let fade: Animation | undefined
    function cancelEnter() {
      clearTimeout(enter)
      row = undefined
    }
    function cancelExit(returning = false) {
      clearTimeout(leave)
      leave = undefined
      if (fade) {
        fade.onfinish = null
        if (returning && fade instanceof CSSAnimation) {
          fade.playbackRate = 1
          fade.play()
        } else fade.cancel()
        fade = undefined
      }
    }
    function scheduleExit() {
      const active = preview()
      if (!active || (active.kind === 'folder' && !active.hover) || leave !== undefined) return
      leave = window.setTimeout(
        () => {
          const el = document.querySelector<HTMLElement>('.tab-preview')
          if (preview() !== active || el?.dataset.menu) {
            cancelExit()
            return
          }
          function done() {
            if (preview() === active) exit(true)
            cancelExit()
          }
          if (
            !el ||
            !get().data.settings.animations ||
            matchMedia('(prefers-reduced-motion:reduce)').matches
          ) {
            done()
            return
          }
          if (active.kind === 'folder' || active.kind === 'appPreview') {
            // Reuse the entry animation, including its current position
            // when a pointer returns before the card has gone away.
            fade = el
              .getAnimations()
              .find(
                (a) =>
                  a instanceof CSSAnimation &&
                  a.animationName === (active.kind === 'folder' ? 'folder-reveal' : 'app-reveal'),
              )
            if (!fade) return done()
            fade.onfinish = done
            fade.reverse()
            return
          }
          fade = el.animate(
            [
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: 'scale(.9)' },
            ],
            {
              duration: 68,
              easing: 'ease-out',
              fill: 'both',
            },
          )
          fade.onfinish = done
        },
        active.kind === 'folder' ? 125 : 170,
      )
    }
    function over(target: EventTarget | null) {
      const el = target instanceof Element ? target : null
      if (el?.closest('.tab-preview')) {
        cancelEnter()
        cancelExit(true)
        return
      }
      // The minus has its own tooltip. Moving from the folder title to
      // this control also cancels a preview that has not opened yet.
      const next = el?.closest('.folder > .row-close')
        ? undefined
        : (el?.closest<HTMLElement>('.sidebar [data-item]') ?? undefined)
      const active = preview()
      if (active && next?.dataset.item === active.id) {
        cancelEnter()
        cancelExit(true)
        return
      }
      if (next === row && next) return
      cancelEnter()
      scheduleExit()
      if (!next || !candidate(next)) return
      row = next
      enter = window.setTimeout(
        () => {
          if (row !== next || !next.isConnected || !next.matches(':hover')) return
          const panel = candidate(next)
          if (panel && (!get().panel || preview())) {
            cancelExit()
            present(panel, next)
          }
        },
        next.classList.contains('folder') ? 430 : 250,
      )
    }
    // Sliding the Library away can put a different row under a stationary
    // pointer. Chromium sends pointerover again after the last frame. Arm
    // previews on the next move, even if it stays within that same row.
    let afterSwipe = false
    function onSwipe() {
      clear()
      afterSwipe = true
      document.addEventListener('pointermove', resume, true)
    }
    function resume(e: PointerEvent) {
      if (e.pointerType === 'touch' || e.buttons || trackingSidebarSwipe()) return
      document.removeEventListener('pointermove', resume, true)
      afterSwipe = false
      over(e.target)
    }
    function onOver(e: PointerEvent) {
      if (!afterSwipe && e.pointerType !== 'touch' && !e.buttons) over(e.target)
    }
    function onOut(e: PointerEvent) {
      if (!e.relatedTarget) over(null)
    }
    function down(e: PointerEvent) {
      cancelEnter()
      cancelExit()
      if (preview() && !(e.target instanceof Element && e.target.closest('.tab-preview'))) dismiss()
    }
    function scroll(e: Event) {
      if (e.target instanceof Element && e.target.closest('.sidebar')) {
        cancelEnter()
        cancelExit()
        exit(true)
      }
    }
    function clear() {
      cancelEnter()
      cancelExit()
      exit(true)
    }
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('scroll', scroll, true)
    document.addEventListener('arc:sidebar-swipe', onSwipe)
    window.addEventListener('resize', clear)
    return () => {
      cancelEnter()
      cancelExit()
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('scroll', scroll, true)
      document.removeEventListener('arc:sidebar-swipe', onSwipe)
      document.removeEventListener('pointermove', resume, true)
      window.removeEventListener('resize', clear)
    }
  }, [])
}
