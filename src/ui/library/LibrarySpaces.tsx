import { SymbolMark } from '../common/SymbolMark'
import { useState, type CSSProperties, type DragEvent } from 'react'
import { ClearTodayButton } from '../sidebar/Today'
import { SpaceDisc } from '../spaces/SpaceDisc'
import { Ellipsis, GripHorizontal, Paintbrush } from 'lucide-react'
import type { Position, Space } from '../../shared/types'
import { activePage, moveItems, titleOf } from '../../shared/workspace'
import { themeValues } from '../../shared/themes'
import { execute } from '../browser/actions'
import { focusTab } from '../browser/navigation'
import { get, organize, present, toast, update, useUI } from '../store'
import { Favicon, FolderIcon } from '../common/Icons'
import { IconButton, LineEdit } from '../common/Controls'
import { openSpaceMenu } from '../spaces/menu'
import { moveSpaceAt } from '../spaces/Spaces'

type Drop = { kind: 'item'; id: string } | { kind: 'space'; id: string }
const dragType = 'application/x-arc-sidebar'
function start(e: DragEvent, data: Drop) {
  e.stopPropagation()
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData(dragType, JSON.stringify(data))
}
function allow(e: DragEvent) {
  if (!e.dataTransfer.types.includes(dragType)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
}
function drop(e: DragEvent, position: Position) {
  if (!e.dataTransfer.types.includes(dragType)) return
  e.preventDefault()
  e.stopPropagation()
  try {
    const data: Drop = JSON.parse(e.dataTransfer.getData(dragType))
    if (data.kind === 'space')
      moveSpaceAt(
        data.id,
        get().data.spaces.findIndex((sp) => sp.id === position.spaceId),
      )
    else if (data.kind === 'item' && get().data.items[data.id]) {
      let ok = false
      organize('Move to Space', (s) => {
        ok = moveItems(s.data, [data.id], position)
      })
      if (!ok) toast('Can’t move that item here.')
    }
  } catch {
    /* Ignore drags from another application. */
  }
}

function CardList({ ids, pos }: { ids: string[]; pos: Position }) {
  const s = useUI()
  return (
    <div className="manager-list" onDragOver={allow} onDrop={(e) => drop(e, pos)}>
      {ids.map((id, index) => {
        const item = s.data.items[id]
        const folder = item.kind === 'folder'
        const into = { spaceId: pos.spaceId, zone: 'pinned', folderId: id } as const
        return (
          <div key={id}>
            <button
              draggable
              onDragStart={(e) => start(e, { kind: 'item', id })}
              onDragOver={allow}
              onDrop={(e) => drop(e, folder ? into : { ...pos, index })}
              className="manager-item"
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
              <span className="truncate">{titleOf(item)}</span>
            </button>
            {folder && (s.layout.folders[id] ?? item.open) && (
              <CardList ids={item.children} pos={into} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function Card({ space }: { space: Space }) {
  const s = useUI()
  const [editing, rename] = useState(false)
  const theme =
    s.panel?.kind === 'theme' && s.panel.spaceId === space.id && s.themePreview
      ? s.themePreview
      : space.theme
  const colors = themeValues(
    theme,
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  return (
    <section
      className="manager-card"
      style={colors.style as CSSProperties}
      data-light-ink={colors.lightInk}
      data-id={space.id}
      aria-label={space.name + ' Space'}
      onDragOver={allow}
      onDrop={(e) => drop(e, { spaceId: space.id, zone: 'pinned' })}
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
            value={space.name}
            save={(name) => {
              organize('Rename Space', (s) => {
                const v = s.data.spaces.find((x) => x.id === space.id)
                if (v) v.name = name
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
              { x: bounds.right, y: bounds.top + 25, height: 0, width: 0 },
            )
          }}
        >
          <Paintbrush size={15} />
        </IconButton>
      </header>
      <div className="manager-body">
        <CardList ids={space.pinned} pos={{ spaceId: space.id, zone: 'pinned' }} />
        <div className="manager-divider rule">
          <i />
          {space.today.length > 0 && <ClearTodayButton space={space} card />}
        </div>
        <CardList ids={space.today} pos={{ spaceId: space.id, zone: 'today' }} />
      </div>
      <footer>
        <button
          className="grip"
          aria-label={'Move ' + space.name}
          draggable
          onDragStart={(e) => start(e, { kind: 'space', id: space.id })}
          onKeyDown={(e) => {
            if (!e.key.startsWith('Arrow')) return
            const index = s.data.spaces.findIndex((v) => v.id === space.id)
            if (e.key === 'ArrowLeft') moveSpaceAt(space.id, index - 1)
            if (e.key === 'ArrowRight') moveSpaceAt(space.id, index + 1)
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
}
export function LibrarySpaces() {
  const spaces = useUI((s) => s.data.spaces)
  return (
    <div className="manager">
      {spaces.map((space) => (
        <Card key={space.id} space={space} />
      ))}
      <button className="manager-add" aria-label="New Space" onClick={() => execute('newSpace')}>
        <SpaceDisc />
      </button>
    </div>
  )
}
