import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type RefObject,
} from 'react'
import { ChevronRight, EllipsisVertical, Folder, FolderOpen } from 'lucide-react'
import { bookmarkAncestors, type BookmarkIndex } from '../../shared/bookmarkTree'
import type { BookmarkNode } from '../../shared/bookmarks'
import { request } from '../store'
import { Favicon } from '../common/Icons'

export interface BookmarkDrag {
  start: (e: DragEvent, item: BookmarkNode) => void
  end: () => void
  over: (e: DragEvent, item: BookmarkNode, tree?: boolean) => void
  drop: (e: DragEvent, item: BookmarkNode, tree?: boolean) => void
}
type RowMenu = (event: MouseEvent, item: BookmarkNode, tree?: boolean) => void

// Keep the full scroll range and a small overscan. Screen readers can
// still access the active row and the total size when it leaves the view.
function useRows(
  view: RefObject<HTMLElement | null>,
  count: number,
  step: number,
  cursor: number,
  top: number,
) {
  const [offset, setOffset] = useState(0)
  const [height, setHeight] = useState(640)
  useLayoutEffect(() => {
    const box = view.current!
    const read = () => {
      setHeight(box.clientHeight)
      setOffset(box.scrollTop)
    }
    const observer = new ResizeObserver(read)
    observer.observe(box)
    box.addEventListener('scroll', read)
    read()
    return () => {
      box.removeEventListener('scroll', read)
      observer.disconnect()
    }
  }, [view])
  const first = count <= 150 ? 0 : Math.min(count, Math.max(0, Math.floor((offset - top) / step) - 10))
  const last = count <= 150 ? count : Math.min(count, first + Math.ceil(height / step) + 21)
  const indices = Array.from({ length: last - first }, (_, i) => i + first)
  if (cursor >= 0 && cursor < count && (cursor < first || cursor >= last)) indices.push(cursor)
  return indices
}
export function showBookmarkRow(box: HTMLElement | null, index: number, step = 40, top = 32) {
  if (!box || index < 0) return
  const y = top + index * step
  if (y < box.scrollTop) box.scrollTop = y
  else if (y + step > box.scrollTop + box.clientHeight) box.scrollTop = y + step - box.clientHeight
}

export function BookmarkFolders({
  tree,
  active,
  open,
  menu,
  drag,
  search,
}: {
  tree: BookmarkIndex
  active: string
  open: (id: string) => void
  menu: RowMenu
  drag: BookmarkDrag
  search: boolean
}) {
  const [expanded, expand] = useState(() => new Set<string>(['1']))
  const [cursor, setCursor] = useState(active)
  const ref = useRef<HTMLDivElement>(null)
  const prefix = useId()
  const rows = useMemo(() => {
    const folders: {
      item: BookmarkNode
      depth: number
      canOpen: boolean
      size: number
      index: number
    }[] = []
    function walk(items: BookmarkNode[], depth: number) {
      const entries = items.filter((child) => child.children)
      entries.forEach((item, index) => {
        const canOpen = !!item.children?.some((child) => child.children)
        folders.push({ item, depth, canOpen, index, size: entries.length })
        if (canOpen && expanded.has(item.id)) walk(item.children!, depth + 1)
      })
    }
    walk(tree.get('0')?.children ?? [], 0)
    return folders
  }, [tree, expanded])
  const index = rows.findIndex((row) => row.item.id === cursor)
  const indices = useRows(ref, rows.length, 33, index, 8)
  const ready = tree.has(active)
  useLayoutEffect(() => {
    setCursor(active)
    expand((old) => new Set([...old, ...bookmarkAncestors(tree, active).map((n) => n.id)]))
  }, [active, ready])
  useLayoutEffect(() => {
    showBookmarkRow(ref.current, index, 33, 8)
  }, [index])
  const toggle = (id: string) => {
    const next = new Set(expanded)
    if (!next.delete(id)) next.add(id)
    expand(next)
  }
  return (
    <div
      ref={ref}
      className="bm-tree"
      role="tree"
      aria-label="Bookmark folder tree"
      tabIndex={0}
      aria-activedescendant={index >= 0 ? prefix + cursor : undefined}
      onKeyDown={(e) => {
        const row = rows[index]
        if (e.metaKey || e.ctrlKey || e.altKey || !rows.length) return
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? rows.length - 1
              : e.key === 'ArrowDown'
                ? index + 1
                : e.key === 'ArrowUp'
                  ? index - 1
                  : null
        if (next !== null) {
          e.preventDefault()
          setCursor(rows[Math.max(0, Math.min(rows.length - 1, next))].item.id)
        } else if (row && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          open(row.item.id)
        } else if (row && e.key === 'ArrowRight' && row.canOpen) {
          e.preventDefault()
          if (expanded.has(row.item.id)) setCursor(rows[index + 1].item.id)
          else toggle(row.item.id)
        } else if (row && e.key === 'ArrowLeft') {
          e.preventDefault()
          if (expanded.has(row.item.id) && row.canOpen) toggle(row.item.id)
          else if (row.depth) setCursor(row.item.parentId!)
        }
      }}
    >
      <div style={{ height: rows.length * 33 }}>
        {indices.map((i) => {
          const { item, depth, canOpen, index, size } = rows[i]
          const picked = item.id === active && !search
          const FolderMark = picked ? FolderOpen : Folder
          return (
            <div
              key={item.id}
              id={prefix + item.id}
              role="treeitem"
              aria-level={depth + 1}
              aria-expanded={canOpen ? expanded.has(item.id) : undefined}
              aria-label={item.title}
              title={item.title}
              aria-selected={picked}
              aria-posinset={index + 1}
              aria-setsize={size}
              className="bm-tree-item"
              style={{ top: i * 33, paddingLeft: depth * 15 + 4 }}
              data-cursor={cursor === item.id}
              draggable={!item.folderType}
              onDragStart={(e) => drag.start(e, item)}
              onDragEnd={drag.end}
              onDragOver={(e) => drag.over(e, item, true)}
              onDrop={(e) => drag.drop(e, item, true)}
              onContextMenu={(e) => menu(e, item, true)}
              onClick={() => {
                setCursor(item.id)
                open(item.id)
              }}
            >
              <span
                className="bm-expand"
                aria-hidden
                onClick={(e) => {
                  if (canOpen) {
                    e.stopPropagation()
                    toggle(item.id)
                    setCursor(item.id)
                  }
                }}
              >
                {canOpen && <ChevronRight size={16} strokeWidth={2} />}
              </span>
              <FolderMark size={20} fill="currentColor" strokeWidth={1.4} />
              <span className="bm-label">{item.title}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function useBookmarkImages(profileId: string, revision: number, visible: string[]) {
  const [images, setImages] = useState<{ revision: number; values: Record<string, string> }>()
  const key = visible.join(',')
  useLayoutEffect(() => {
    let active = true
    if (!key) return
    let frame: number | undefined
    const load = () => {
      if (frame !== undefined) return
      frame = requestAnimationFrame(() => {
        frame = undefined
        void request('bookmarks', { profileId, op: { kind: 'icons', ids: key.split(',') } })
          .then((reply) => {
            if (active && reply.icons) setImages({ revision, values: reply.icons })
          })
          .catch(() => {})
      })
    }
    const off = window.arc.on('visitRecorded', (p) => {
      if (p === profileId) load()
    })
    load()
    return () => {
      active = false
      if (frame !== undefined) cancelAnimationFrame(frame)
      off()
    }
  }, [key, profileId, revision])
  return images?.revision === revision ? images.values : undefined
}

export function BookmarkList({
  profileId,
  revision,
  view,
  rows,
  cursor,
  selected,
  drag,
  menu,
  choose,
  open,
  prefix,
  cut,
}: {
  profileId: string
  revision: number
  view: RefObject<HTMLElement | null>
  rows: BookmarkNode[]
  cursor: number
  selected: Set<string>
  drag: BookmarkDrag
  menu: RowMenu
  choose: (e: MouseEvent, item: BookmarkNode, i: number) => void
  open: (item: BookmarkNode, background?: boolean) => void
  prefix: string
  cut?: Set<string>
}) {
  const indices = useRows(view, rows.length, 40, cursor, 32)
  const icons = useBookmarkImages(
    profileId,
    revision,
    indices.flatMap((i) => (rows[i].url ? [rows[i].id] : [])).slice(0, 192),
  )
  return (
    <div className="bm-card" style={{ height: rows.length * 40 + 16 }}>
      {indices.map((i) => {
        const item = rows[i]
        const picked = selected.has(item.id)
        const title = item.title || item.url || 'Untitled folder'
        const style: CSSProperties = { top: i * 40 + 8 }
        return (
          <div
            key={item.id}
            id={prefix + item.id}
            data-bm-id={item.id}
            role="option"
            aria-selected={picked}
            aria-posinset={i + 1}
            aria-setsize={rows.length}
            aria-label={title}
            className="bm-row"
            style={style}
            data-cursor={cursor === i}
            data-cut={!!cut?.has(item.id)}
            draggable
            onDragStart={(e) => drag.start(e, item)}
            onDragEnd={drag.end}
            onDragOver={(e) => drag.over(e, item)}
            onDrop={(e) => drag.drop(e, item)}
            onClick={(e) => choose(e, item, i)}
            onDoubleClick={() => open(item)}
            onAuxClick={(e) => {
              if (e.button === 1) open(item, true)
            }}
            onContextMenu={(e) => menu(e, item)}
          >
            <span className="bm-icon">
              {item.url ? (
                <Favicon size={16} url={item.url} favicon={icons?.[item.id]} />
              ) : (
                <Folder size={20} fill="currentColor" strokeWidth={1.4} />
              )}
            </span>
            <span className="bm-label" title={title}>
              {item.title || item.url}
            </span>
            {item.url && picked && (
              <span className="bm-url" title={item.url}>
                {item.url}
              </span>
            )}
            <button
              className="ws-round"
              aria-label={'More actions for ' + title}
              aria-haspopup="menu"
              tabIndex={i === cursor ? 0 : -1}
              onClick={(e) => menu(e, item)}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <EllipsisVertical size={18} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
