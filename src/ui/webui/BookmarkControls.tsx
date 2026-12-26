import { useLayoutEffect, useRef, useState } from 'react'
import { asAddress, webURL } from '../../shared/urls'
import type { BookmarkEdit, BookmarkNode } from '../../shared/bookmarks'
import { SettingsDialog } from './SettingsDialog'

export type BookmarkDraft = { revision: number; folder: boolean; parentId: string; item?: BookmarkNode }
export function BookmarkEditor({
  draft,
  close,
  save,
}: {
  draft: BookmarkDraft
  close: () => void
  save: (edit: BookmarkEdit) => void
}) {
  const [name, setName] = useState(draft.item?.title ?? '')
  const [value, setValue] = useState(draft.item?.url ?? '')
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    field.current?.select()
  }, [])
  const title = draft.folder
    ? draft.item
      ? 'Rename folder'
      : 'Add folder'
    : draft.item
      ? 'Edit bookmark'
      : 'Add bookmark'
  const url = webURL(asAddress(value) ?? '')?.href
  const valid = draft.folder ? !!name.trim() : !!url
  return (
    <SettingsDialog title={title} className="bm-dialog" close={close}>
      <form
        className="ws-editor"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          const changes = { title: name, ...(!draft.folder && { url }) }
          save(
            draft.item
              ? { kind: 'update', id: draft.item.id, changes }
              : { kind: 'create', entry: { ...changes, parentId: draft.parentId } },
          )
        }}
      >
        <h3>{title}</h3>
        <label>
          Name
          <input ref={field} maxLength={4096} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {!draft.folder && (
          <label>
            URL
            <input
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!value && !valid}
              maxLength={32768}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
        )}
        {!valid && value && !draft.folder && <p role="alert">Enter a valid website address.</p>}
        <div className="ws-actions">
          <button type="button" className="ws-button" onClick={close}>
            Cancel
          </button>
          <button className="ws-button main" disabled={!valid}>
            Save
          </button>
        </div>
      </form>
    </SettingsDialog>
  )
}

export type BookmarkMenuEntry = {
  label: string
  run: () => void
  disabled?: boolean
  hint?: string
} | null
export interface BookmarkPopup {
  point: { x: number; y: number }
  title: string
  actions: BookmarkMenuEntry[]
  focus?: HTMLElement
}
export function BookmarkMenu({ popup, close }: { popup: BookmarkPopup; close: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = root.current!
    const area = menu.parentElement!.getBoundingClientRect()
    const { x, y } = popup.point
    const end = area.width - menu.offsetWidth - 5
    menu.style.left = Math.max(5, Math.min(end, x - area.left)) + 'px'
    menu.style.top = Math.max(5, Math.min(area.height - menu.offsetHeight - 5, y - area.top)) + 'px'
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (e.target instanceof Node && !menu.contains(e.target)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [popup, close])
  return (
    <div
      ref={root}
      role="menu"
      className="bm-menu"
      aria-label={popup.title}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault()
          close()
          popup.focus?.focus({ preventScroll: true })
          return
        }
        const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
        if (!items.length) return
        const current = items.indexOf(document.activeElement as HTMLButtonElement)
        const step =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : e.key === 'ArrowDown'
                ? current + 1
                : e.key === 'ArrowUp'
                  ? current - 1
                  : undefined
        if (step !== undefined) {
          e.preventDefault()
          items[(step + items.length) % items.length].focus()
        }
      }}
    >
      {popup.actions.map((action, i) =>
        action ? (
          <button
            key={i}
            role="menuitem"
            disabled={action.disabled}
            onClick={() => {
              close()
              action.run()
            }}
          >
            <span>{action.label}</span>
            {action.hint && <kbd>{action.hint}</kbd>}
          </button>
        ) : (
          <hr key={i} />
        ),
      )}
    </div>
  )
}
