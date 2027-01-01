import { SymbolMark } from '../common/SymbolMark'
import {
  memo,
  useLayoutEffect,
  useMemo,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { flushSync } from 'react-dom'
import { ClearTodayButton } from '../sidebar/Today'
import { SpaceDisc } from '../spaces/SpaceDisc'
import { Ellipsis, GripHorizontal, Minus, Paintbrush } from 'lucide-react'
import type { SidebarSlice } from '../../shared/sidebarRows'
import { cardIndex, cardBand } from '../../shared/cardRows'
import type { Position, Space } from '../../shared/types'
import { activePage, renameSpace, titleOf } from '../../shared/workspace'
import { themeValues } from '../../shared/themes'
import { execute } from '../browser/actions'
import { cardCloseAction, closeCardTab, focusTab } from '../browser/navigation'
import { current, organize, present, update, useUI } from '../store'
import { ArchiveIcon, Favicon, FolderIcon } from '../common/Icons'
import { IconButton, LineEdit } from '../common/Controls'
import { openSpaceMenu } from '../spaces/menu'
import { moveSpaceAt } from '../spaces/Spaces'
import { CardStrip } from './CardStrip'
import { beginCardDrag } from './cardDrag'

// The first child follows its folder without a gap. Use the actual
// cumulative heights to choose rows and leave the scrollbar unchanged.
function CardBody({ space, scroll }: { space: Space; scroll: RefObject<number> }) {
  const s = useUI()
  const selected = current({ ...s, spaceId: space.id }).tab?.id
  const index = useMemo(
    () => cardIndex(s.data, space, s.layout.folders),
    [s.data.items, space.pinned, space.today, s.layout.folders],
  )
  const list = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<string>()
  const [drag, setDrag] = useState<string>()
  const [band, setBand] = useState(() => cardBand(scroll.current, innerHeight))
  useLayoutEffect(() => {
    const box = list.current!
    box.scrollTop = scroll.current
    if (!index.large) return
    const refresh = () => {
      const next = cardBand(box.scrollTop, box.clientHeight)
      setBand((prev) => (prev.from === next.from && prev.end === next.end ? prev : next))
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(box)
    refresh()
    return () => observer.disconnect()
  }, [index.large, scroll])
  const { pinned, today } = index.rows(band.from, band.end, focus, drag)
  function entries(rows: SidebarSlice[], pos: Position): ReactNode {
    return (
      <div className="manager-list" data-zone={pos.zone} data-folder={pos.folderId}>
        {rows.map((part) => {
          if ('from' in part) {
            const height = index.gapHeight(part.from, part.count)
            return <div key={'gap:' + part.from} aria-hidden="true" style={{ flex: 'none', height }} />
          }
          const { id } = part.line
          const item = s.data.items[id]
          const folder = item.kind === 'folder'
          const keep = !folder && cardCloseAction(item, pos.zone, selected) === 'keep'
          const title = titleOf(item)
          const into = { spaceId: pos.spaceId, zone: 'pinned', folderId: id } as const
          return (
            <div key={id} className="manager-entry">
              <button
                data-entry={id}
                aria-expanded={folder ? (s.layout.folders[id] ?? item.open) : undefined}
                onPointerDown={(e) => beginCardDrag(e, id)}
                className="manager-item"
                onAuxClick={(e) => {
                  if (!folder && e.button === 1) void closeCardTab(id, pos)
                }}
                onClick={() => {
                  if (folder)
                    update((s) => {
                      const f = s.data.items[id]
                      if (f.kind === 'folder') s.layout.folders[id] = !(s.layout.folders[id] ?? f.open)
                    })
                  else focusTab(id, undefined, pos.spaceId)
                }}
              >
                {folder ? (
                  item.icon && !item.icon.startsWith('symbol:') ? (
                    <span>{item.icon}</span>
                  ) : (
                    <FolderIcon icon={item.icon} size={19} open={s.layout.folders[id] ?? item.open} />
                  )
                ) : (
                  <Favicon {...activePage(item)} icon={item.icon} />
                )}
                <span className="truncate">{title}</span>
              </button>
              {!folder && (
                <button
                  className="manager-close"
                  aria-label={(keep ? 'Close ' : 'Archive ') + title}
                  data-tip={keep ? 'Close and Keep Pinned' : 'Archive this tab'}
                  onClick={() => void closeCardTab(id, pos)}
                >
                  {keep ? <Minus size={18} strokeWidth={8 / 3} /> : <ArchiveIcon />}
                </button>
              )}
              {folder && (s.layout.folders[id] ?? item.open) && entries(part.nested, into)}
            </div>
          )
        })}
      </div>
    )
  }
  function entry(target: EventTarget | null) {
    return target instanceof Element
      ? target.closest('.manager-entry')?.querySelector<HTMLElement>(':scope > [data-entry]')?.dataset
          .entry
      : undefined
  }
  return (
    <div
      className="manager-body"
      ref={list}
      onFocusCapture={(e) => {
        if (index.large) setFocus(entry(e.target))
      }}
      onBlurCapture={(e) => {
        if (index.large) setFocus(entry(e.relatedTarget))
      }}
      onGotPointerCapture={(e) => {
        if (index.large) setDrag(entry(e.target))
      }}
      onLostPointerCapture={() => setDrag(undefined)}
      onScroll={(e) => {
        const box = e.currentTarget
        scroll.current = box.scrollTop
        if (!index.large) return
        const next = cardBand(box.scrollTop, box.clientHeight)
        if (next.from !== band.from || next.end !== band.end) flushSync(() => setBand(next))
      }}
    >
      {entries(pinned, { spaceId: space.id, zone: 'pinned' })}
      <div className="manager-divider rule">
        <i />
        {space.today.length > 0 && <ClearTodayButton space={space} card />}
      </div>
      {entries(today, { spaceId: space.id, zone: 'today' })}
    </div>
  )
}

const Card = memo(function Card({ space, near }: { space: Space; near: boolean }) {
  const [editing, rename] = useState(false)
  const [focused, focus] = useState(false)
  const [dragging, drag] = useState(false)
  const s = useUI((s) => {
    if (near || editing || focused || dragging) return s
    // Keep an open picker attached to its original button.
    if (s.panel?.kind === 'theme' && s.panel.spaceId === space.id) return s
    if (s.panel?.kind === 'icon' && s.panel.id === space.id) return s
    return undefined
  })
  const scroll = useRef(0)
  const slot = {
    className: 'manager-card space-preview',
    'data-id': space.id,
    'aria-label': space.name + ' Space',
  }
  // Keep the actual slot for reordering and keyboard navigation. Restore
  // its list and colors before focus enters from either end of the strip.
  if (!s)
    return (
      <section
        {...slot}
        tabIndex={0}
        onFocus={(e) => {
          const card = e.currentTarget
          const previous = e.relatedTarget
          const backwards =
            previous instanceof Node &&
            !!(card.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING)
          flushSync(() => focus(true))
          card.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
          const buttons = card.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
          buttons[backwards ? buttons.length - 1 : 0]?.focus({ preventScroll: true })
        }}
      />
    )
  const theme =
    s.panel?.kind === 'theme' && s.panel.spaceId === space.id && s.themePreview
      ? s.themePreview
      : space.theme
  const colors = themeValues(
    theme,
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
    { systemDark: s.systemDark, surface: 'preview' },
  )
  return (
    <section
      {...slot}
      style={colors.style as CSSProperties}
      data-light-ink={colors.lightInk}
      onFocusCapture={() => focus(true)}
      onBlurCapture={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) focus(false)
      }}
      onGotPointerCapture={() => drag(true)}
      onLostPointerCapture={() => drag(false)}
    >
      <header>
        <button
          className="manager-emoji"
          data-tip="Edit Space icon"
          aria-expanded={s.panel?.kind === 'icon' && s.panel.id === space.id}
          aria-label={'Change icon for ' + space.name}
          onClick={(e) => present({ kind: 'icon', id: space.id, space: true }, e.currentTarget)}
        >
          {space.icon ? <SymbolMark icon={space.icon} size={18} /> : <i />}
        </button>
        {editing ? (
          <LineEdit
            label="Space name"
            value={space.automaticName ? '' : space.name}
            allowEmpty
            save={(name) => {
              organize('Rename Space', (s) => {
                renameSpace(s.data, space.id, name)
              })
              rename(false)
            }}
            cancel={() => rename(false)}
          />
        ) : (
          <button
            className="manager-name truncate"
            onClick={() => rename(true)}
            onContextMenu={(e) => {
              e.preventDefault()
              rename(true)
            }}
          >
            {space.name}
          </button>
        )}
        <IconButton
          label={'Edit theme for ' + space.name}
          onClick={(e) => {
            const bounds = e.currentTarget.closest('section')!.getBoundingClientRect()
            present(
              { kind: 'theme', spaceId: space.id },
              {
                x: bounds.right,
                y: e.detail ? e.clientY : bounds.top + 25,
                height: 0,
                width: bounds.width,
              },
            )
          }}
        >
          <Paintbrush size={15} />
        </IconButton>
      </header>
      <CardBody space={space} scroll={scroll} />
      <footer>
        <button
          className="grip"
          aria-label={'Move ' + space.name}
          onPointerDown={(e) => beginCardDrag(e)}
          onKeyDown={(e) => {
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            e.stopPropagation()
            const index = s.data.spaces.findIndex((v) => v.id === space.id)
            const to = index + (e.key === 'ArrowLeft' ? -1 : 1)
            if (to < 0 || to >= s.data.spaces.length) return
            // Follow the same card after React moves it in the strip.
            flushSync(() => moveSpaceAt(space.id, to))
            e.currentTarget.focus({ preventScroll: true })
            e.currentTarget.closest('.manager-card')?.scrollIntoView({
              block: 'nearest',
              inline: 'nearest',
              behavior: 'instant',
            })
          }}
        >
          <GripHorizontal size={22} />
        </button>
        <IconButton
          label={space.name + ' options'}
          onClick={(e) =>
            void openSpaceMenu(space.id, 'library', e.currentTarget, { x: e.clientX, y: e.clientY })
          }
        >
          <Ellipsis size={17} />
        </IconButton>
      </footer>
    </section>
  )
})
export function LibrarySpaces() {
  const spaces = useUI((s) => s.data.spaces)
  return (
    <CardStrip count={spaces.length}>
      {(start, end) => (
        <>
          {spaces.map((space, index) => (
            <Card key={space.id} space={space} near={index >= start && index < end} />
          ))}
          <button className="manager-add" aria-label="New Space" onClick={() => execute('newSpace')}>
            <SpaceDisc />
          </button>
        </>
      )}
    </CardStrip>
  )
}
