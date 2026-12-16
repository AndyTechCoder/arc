import { useEffect } from 'react'
import { recentService } from '../../shared/preview'
import { activePage } from '../../shared/workspace'
import { dismiss, get, present, update, type Panel } from '../store'
import { focusContent } from '../browser/navigation'

function preview(panel = get().panel) {
  return panel?.kind === 'folder' || panel?.kind === 'recentPages' ? panel : undefined
}

function candidate(row: HTMLElement): Panel | undefined {
  const s = get()
  const id = row.dataset.item
  if (
    !id ||
    (s.panel && !preview()) ||
    !s.focused ||
    s.drag ||
    s.editing ||
    s.find ||
    s.multi.length ||
    s.downloadPopup
  )
    return
  const item = s.data.items[id]
  if (item?.kind === 'folder') {
    if (s.data.settings.folderPreview && item.children.length && !(s.layout.folders[id] ?? item.open))
      return { kind: 'folder', id, hover: true }
  } else if (
    item?.kind === 'tab' &&
    s.data.settings.recentPreview &&
    !row.closest('[data-zone="today"]')
  ) {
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
    function cancelExit() {
      clearTimeout(leave)
      leave = undefined
      if (fade) {
        fade.onfinish = null
        fade.cancel()
        fade = undefined
      }
    }
    function scheduleExit() {
      const active = preview()
      if (!active || (active.kind === 'folder' && !active.hover) || leave !== undefined) return
      leave = window.setTimeout(() => {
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
        fade = el.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 80,
          easing: 'ease-out',
          fill: 'both',
        })
        fade.onfinish = done
      }, 38)
    }
    function over(target: EventTarget | null) {
      const el = target instanceof Element ? target : null
      if (el?.closest('.tab-preview')) {
        cancelEnter()
        cancelExit()
        return
      }
      const next = el?.closest<HTMLElement>('.sidebar [data-item]') ?? undefined
      const active = preview()
      if (active && next?.dataset.item === active.id) {
        cancelExit()
        return
      }
      if (next === row && next) return
      cancelEnter()
      scheduleExit()
      if (!next || !candidate(next)) return
      row = next
      enter = window.setTimeout(() => {
        if (row !== next || !next.isConnected || !next.matches(':hover')) return
        const panel = candidate(next)
        if (panel && (!get().panel || preview())) {
          cancelExit()
          present(panel, next)
        }
      }, 450)
    }
    function onOver(e: PointerEvent) {
      if (e.pointerType !== 'touch' && !e.buttons) over(e.target)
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
    function resize() {
      cancelEnter()
      cancelExit()
      exit(true)
    }
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', resize)
    return () => {
      cancelEnter()
      cancelExit()
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', resize)
    }
  }, [])
}
