import { useLayoutEffect, useRef, type DragEvent } from 'react'
import { bookmarkAncestors, bookmarkMoves, type BookmarkIndex } from '../../shared/bookmarkTree'
import type { BookmarkEdit, BookmarkNode, BookmarkPosition } from '../../shared/bookmarks'
import type { BookmarkDrag } from './BookmarkRows'

type Source = { items: BookmarkNode[]; ids: Set<string>; revision: number }
type Marker = { element: HTMLElement; edge: string; destination: BookmarkPosition }

export function useBookmarkDrag(
  tree: BookmarkIndex,
  revision: number,
  selected: BookmarkNode[],
  search: boolean,
  submit: (edits: BookmarkEdit[]) => void,
): BookmarkDrag {
  const active = useRef<Source | undefined>(undefined)
  const hint = useRef<Marker | undefined>(undefined)
  function clear() {
    if (hint.current) delete hint.current.element.dataset.drop
    hint.current = undefined
  }
  function end() {
    active.current = undefined
    clear()
  }
  useLayoutEffect(() => end, [revision, search])
  function target(e: DragEvent, item: BookmarkNode, folder = false): Marker | undefined {
    const source = active.current
    if (!source || source.revision !== revision || source.ids.has(item.id)) return
    const element = e.currentTarget as HTMLElement
    const { top, height } = element.getBoundingClientRect()
    const y = (e.clientY - top) / height
    const into = !!item.children && (folder || search || (y >= 0.25 && y <= 0.75))
    if (!into && (search || item.folderType || !item.parentId)) return
    const parentId = into ? item.id : item.parentId!
    if (source.ids.has(parentId) || bookmarkAncestors(tree, parentId).some((p) => source.ids.has(p.id)))
      return
    const edge = into ? 'inside' : y < 0.5 ? 'before' : 'after'
    return {
      element,
      edge,
      destination: into ? { parentId } : { parentId, index: item.index! + Number(edge === 'after') },
    }
  }
  return {
    start(e, item) {
      if (item.folderType || !item.parentId) {
        e.preventDefault()
        return
      }
      const items = selected.some((node) => node.id === item.id) ? selected : [item]
      active.current = { items, revision, ids: new Set(items.map((n) => n.id)) }
      e.stopPropagation()
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-browser-bookmarks', 'move')
    },
    end,
    over(e, item, folder) {
      if (!active.current) return
      e.stopPropagation()
      e.preventDefault()
      const next = target(e, item, folder)
      e.dataTransfer.dropEffect = next ? 'move' : 'none'
      if (!next) {
        clear()
        return
      }
      if (next.element === hint.current?.element && next.edge === hint.current.edge) return
      clear()
      next.element.dataset.drop = next.edge
      hint.current = next
    },
    drop(e, item, folder) {
      const source = active.current
      if (!source) return
      e.stopPropagation()
      e.preventDefault()
      const next = target(e, item, folder)
      end()
      if (!next) return
      const edits = bookmarkMoves(tree, source.items, next.destination)
      if (edits.length) submit(edits)
    },
  }
}
