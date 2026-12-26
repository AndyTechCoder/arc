import type { TabPointer, TabDestination } from '../../shared/bridge'
import { dropGap } from '../../shared/standalone'
import type { ID, Position } from '../../shared/types'
import {
  droppedText,
  insertDroppedTabs,
  maxDroppedTabs,
  type DroppedDocument,
} from '../../shared/droppedTabs'
import { offeredSlot } from '../../shared/sidebar'
import { profileFor, selectTab } from '../../shared/workspace'
import { linkFormat as format, droppedLink } from '../../shared/dropLinks'
import { focusContent, focusSpace, openURL } from '../browser/navigation'
import { pulse } from '../common/haptics'
import {
  current,
  get,
  notifyError,
  organize,
  request,
  selectInWindow,
  toast,
  update,
  wake,
} from '../store'
import { dragScroll, dragTravel, externalTarget } from './drag'

async function place(data: DataTransfer, target: Position) {
  // Read every DataTransfer field before yielding. The OS revokes the
  // source pasteboard as soon as the drop handler returns.
  const state = get()
  const space = state.data.spaces.find((space) => space.id === target.spaceId)
  if (!space) return
  const profile = profileFor(state.data, space)
  const files = Array.from(data.files)
  const kind = format(data)
  let entries: DroppedDocument[]
  if (files.length) {
    if (files.length > maxDroppedTabs) return toast('Drop up to 32 files at a time.')
    if (profile.id !== current(state).profile.id)
      return toast('Switch to the destination Profile before dropping files.')
    entries = await window.arc.openDroppedFiles(files, profile.id)
    if (entries.length !== files.length)
      return toast(
        files.length === 1
          ? 'This file could not be opened.'
          : 'No files added. One or more files could not be opened.',
      )
    if (current().profile.id !== profile.id) return toast('The destination Profile changed.')
  } else {
    entries = kind ? droppedText(kind, data.getData(kind), profile) : []
    if (!entries.length) return toast('Drop a web address or a text selection.')
  }
  let accepted = false
  let focused = false
  organize(entries.length === 1 ? 'New Tab' : 'New Tabs', (s) => {
    focused = false
    const tabs = insertDroppedTabs(s.data, target, profile.id, entries)
    accepted = !!tabs
    if (!tabs) return
    const first = tabs[0]
    if (target.spaceId === s.spaceId && !current(s).tab) {
      selectTab(s.data, first.id, s.spaceId)
      selectInWindow(s, first.id)
      focused = true
    } else {
      // Keep reading the source tab. Further documents load on selection.
      wake(s, first.pages[0], profile.id)
    }
  })
  if (!accepted)
    toast(
      target.zone === 'favorites'
        ? 'Not enough room in Favorites.'
        : 'The destination changed. Try dropping again.',
    )
  else if (focused) focusContent()
}

// Browser-window drops and drag images use the system drag session.
// The Sidebar's insertion gaps and scroll bands are shared with row drags.
// Never replace a live guest with a screenshot while it owns a drag.
export function watchSidebarDrops(modal: () => boolean) {
  let remote: TabPointer | undefined
  let revealed = false
  let original: ID | undefined
  let offered: string | undefined
  const scroll = dragScroll(position)

  function clear(restore = true) {
    remote = undefined
    scroll.stop()
    travel.stop()
    offered = undefined
    const origin = original
    original = undefined
    if (get().drag?.external || revealed)
      update((s) => {
        if (s.drag?.external) s.drag = undefined
        if (revealed) s.edge = false
      })
    revealed = false
    if (restore && origin && get().spaceId !== origin) focusSpace(origin, 'drag')
  }

  function available() {
    const s = get()
    return (
      !modal() &&
      !s.intro &&
      !s.panel &&
      !s.mediaFullscreen &&
      !s.library &&
      !s.permissions.length &&
      !s.editing &&
      (!s.drag || s.drag.external) &&
      ['browser', 'blank', 'incognito'].includes(s.options.mode)
    )
  }
  function allow(event: DragEvent) {
    return (
      event.isTrusted &&
      !event.defaultPrevented &&
      available() &&
      event.target instanceof Element &&
      !event.target.closest('input,textarea,[contenteditable=true],.easel-editor') &&
      !!event.dataTransfer &&
      (event.dataTransfer.types.includes('Files') || !!format(event.dataTransfer))
    )
  }

  const travel = dragTravel((drag, next) => {
    original ??= get().spaceId
    focusSpace(next, 'drag')
    position(drag.x, drag.y)
  })

  function position(x: number, y: number) {
    const sidebar = document.elementFromPoint(x, y)?.closest<HTMLElement>('.sidebar')
    if (!sidebar) return clear()
    const drag = externalTarget(x, y, remote?.single)
    if (remote?.grab && remote.single) Object.assign(drag, remote.grab)
    if (drag.slot !== undefined && remote && remote.count > 1) {
      drag.slot = undefined
      drag.target = undefined
    }
    if (get().options.mode === 'blank' && drag.target?.zone !== 'today') drag.target = undefined
    const scrolling = scroll.track(x, y)
    if (!remote) travel.track(drag, sidebar, scrolling)
    const slot = offeredSlot(drag)
    if (slot && slot !== offered) pulse('reorder')
    offered = slot
    const old = get().drag
    if (
      !old?.external ||
      old.x !== x ||
      old.y !== y ||
      old.over !== drag.over ||
      old.slot !== drag.slot ||
      offeredSlot(old) !== slot
    )
      update((s) => {
        s.drag = drag
      })
    return drag.target
  }

  window.arc.on('draggedTabs', (value) => {
    if (!value) {
      if (remote) clear()
      return
    }
    const {
      point: { x, y },
      reply,
    } = value
    const el = document.elementFromPoint(x, y)
    let destination: TabDestination | undefined
    if (available() && el && !el.closest('input,textarea,[contenteditable=true]')) {
      if (el.closest('.sidebar')) {
        remote = value
        const target = position(x, y)
        const gap = target && dropGap(get().data, target)
        if (gap) destination = { gap }
      } else {
        if (remote) clear()
        destination = {}
      }
    } else if (remote) clear()
    if (reply !== undefined) {
      clear(false)
      void request('tabDrop', { reply, destination }).catch(notifyError)
    }
  })

  function emptyCard(event: DragEvent) {
    return (
      (event.target as Element).closest('.panes > .empty-page') &&
      !current().tab &&
      !get().peek &&
      !event.dataTransfer!.types.includes('Files')
    )
  }

  function over(event: DragEvent) {
    if (!allow(event)) return clear()
    const el = event.target as Element
    if (el.closest('.edge-sensor') && get().layout.sidebarHidden) {
      revealed = true
      update((s) => {
        s.edge = true
      })
      event.preventDefault()
      return
    }
    if (emptyCard(event)) {
      clear(false)
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
      return
    }
    if (!el.closest('.sidebar')) return clear()
    const target = position(event.clientX, event.clientY)
    event.preventDefault()
    event.dataTransfer!.dropEffect = target ? 'copy' : 'none'
  }
  window.addEventListener('dragenter', over)
  window.addEventListener('dragover', over)
  // Normally the OS cancels by leaving the destination. Also handle a
  // window that receives Escape or the next press without a dragleave.
  const interrupted = () => {
    if (get().drag?.external || revealed) clear()
  }
  window.addEventListener('blur', interrupted)
  window.addEventListener('pointerdown', interrupted, true)
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && (get().drag?.external || revealed)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        clear()
      }
    },
    true,
  )
  window.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) clear()
  })
  window.addEventListener('dragend', () => clear())
  window.addEventListener('drop', (event) => {
    if (!allow(event)) return clear()
    if (emptyCard(event)) {
      event.preventDefault()
      const url = droppedLink(event.dataTransfer!)
      clear(!url)
      if (url) {
        openURL(url)
        void request('window', 'activateDrop').catch(notifyError)
      }
      return
    }
    if (!(event.target as Element).closest('.sidebar')) return clear()
    const target = position(event.clientX, event.clientY)
    event.preventDefault()
    clear(!target)
    if (target) void place(event.dataTransfer!, target).catch(notifyError)
  })
}
