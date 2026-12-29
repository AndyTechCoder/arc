import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import {
  CircleCheck,
  Circle,
  Copy,
  Download,
  MessageCircle,
  PencilLine,
  Plus,
  RotateCcw,
} from 'lucide-react'
import type { Page, MediaItem } from '../../shared/types'
import type { Box, CaptureLayout } from '../../shared/capture'
import {
  current,
  dismiss,
  get,
  isMac,
  notifyError,
  patchWorkspace,
  request,
  toast,
  useUI,
} from '../store'
import { exportScreenshot, saveCapture, sendToEasel } from './captureActions'
import { EaselIcon } from '../common/Icons'
import { SystemSymbol } from '../common/SystemSymbol'

const symbols = {
  library: 'captureLibrary',
  copy: 'captureCopy',
  save: 'captureSave',
  share: 'captureMessage',
  edit: 'captureEdit',
  retake: 'captureRetake',
  easel: 'captureNew',
} as const

export function CaptureMenu({
  page,
  finish,
  automatic,
  frame,
  viewport,
  image,
  centered,
  layout,
  editing,
  edit,
  retake,
}: {
  page: Page
  finish: Ref<() => void>
  automatic?: { keep: boolean; toggle: () => void; profileId: string }
  frame: Box
  viewport: Box
  image: string
  centered?: boolean
  layout?: CaptureLayout
  editing: boolean
  edit: () => void
  retake: () => void
}) {
  const s = useUI()
  const [query, search] = useState('')
  const [busy, wait] = useState(false)
  const [stored, remember] = useState<MediaItem>()
  const saved = !!stored && s.data.media.some((m) => m.id === stored.id)
  const checked = automatic?.keep ?? saved
  const finishing = useRef(false)
  // Only deliberately finishing a selection commits a pending copy. In
  // particular, unmounting on Retake, resize or Edit can't write a file.
  useImperativeHandle(finish, () => () => {
    if (editing || finishing.current || busy) return
    if (!automatic?.keep) return dismiss()
    const { profile, page: visible } = current()
    if (
      visible?.id !== page.id ||
      profile.id !== automatic.profileId ||
      get().data.settings.saveCaptureToLibrary !== true
    )
      return dismiss()
    finishing.current = true
    wait(true)
    void saveCapture(image, page, { store: true, layout, autoProfile: automatic.profileId })
      .then(() => {
        if (get().panel === s.panel) dismiss()
      })
      .catch(() => {
        finishing.current = false
        wait(false)
        toast('Couldn’t save to Library. Copy the image or use Save…')
      })
  })
  const [copied, markCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => markCopied(0), 4900)
    return () => clearTimeout(timer)
  }, [copied])
  const [selected, select] = useState(-1)
  const list = useRef<HTMLElement>(null)
  const incognito = s.options.mode === 'incognito'
  const x = frame.x + frame.width + (centered ? 14 : 8.5)
  const matches = (title: string) => title.toLowerCase().includes(query.toLowerCase())
  const destinations = incognito
    ? []
    : Object.values(s.data.docs)
        .filter((d) => d.type === 'easel' && d.profileId === current(s).profile.id && matches(d.title))
        .sort((a, b) => b.updated - a.updated)
        .slice(0, 8)
  // A nearly full-width selection puts the menu over the page's leading
  // edge, never over the Sidebar if the page itself can hold the menu.
  const min = Math.min(viewport.x + 10, innerWidth - 283)
  const max = Math.min(innerWidth - 283, viewport.x + viewport.width - 283)
  const left = Math.max(10, x <= max ? x : Math.max(min, frame.x - 281.5))
  async function perform(action: string, id?: string) {
    if (busy || finishing.current) return
    if (action === 'library' && automatic) return automatic.toggle()
    if (action === 'edit') {
      edit()
      return
    }
    if (action === 'retake') {
      retake()
      return
    }
    wait(true)
    try {
      if (action === 'save' && (await exportScreenshot(image, page))) toast('Capture saved')
      if (action === 'share')
        await request('shareCapture', { image, message: true, point: { x: left + 25, y: top + 195 } })
      if (action === 'library') {
        if (stored) {
          patchWorkspace((data) => {
            if (saved) data.media = data.media.filter((m) => m.id !== stored.id)
            else if (!data.media.some((m) => m.id === stored.id)) data.media.unshift(stored)
          })
        } else {
          const id = await saveCapture(image, page, { store: true, layout })
          remember(get().data.media.find((m) => m.id === id))
        }
      }
      if (action === 'copy') {
        await saveCapture(image, page, { copy: true })
        markCopied((sequence) => sequence + 1)
      }
      if (action === 'easel') await sendToEasel(image, page, id, layout, automatic?.keep)
    } catch (e) {
      notifyError(e)
    } finally {
      wait(false)
    }
  }
  useLayoutEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.isComposing)
        return
      const key = event.key.toLowerCase()
      if (key !== 's' && key !== 'c') return
      if (
        key === 'c' &&
        (editing ||
          (event.target instanceof HTMLInputElement &&
            event.target.selectionStart !== event.target.selectionEnd))
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!editing && !event.repeat) void perform(key === 'c' ? 'copy' : 'save')
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  const actions = [
    ...(!incognito
      ? [
          [
            'library',
            saved ? 'Saved to Library' : 'Save to Library',
            checked ? CircleCheck : Circle,
          ] as const,
        ]
      : []),
    ['copy', 'Copy', Copy],
    ['save', 'Save…', Download],
    ...(isMac() ? [['share', 'Send via iMessage…', MessageCircle] as const] : []),
    ['edit', 'Edit', PencilLine],
    ['retake', 'Retake', RotateCcw],
    ...(!incognito ? [['easel', 'New Easel', Plus] as const] : []),
  ] as const
  const filtered = actions.filter(
    ([action, title]) => matches(title) || (action === 'library' && matches('Save to Library')),
  )
  const rows = [
    ...filtered.map(([action, title, Icon]) => ({
      key: action,
      action,
      title,
      Icon,
      id: undefined as string | undefined,
      group: action === 'easel' ? 2 : action === 'edit' || action === 'retake' ? 1 : 0,
    })),
    ...destinations.map((doc) => ({
      key: doc.id,
      id: doc.id,
      action: 'easel' as const,
      title: doc.title || 'Untitled Easel',
      Icon: EaselIcon,
      group: 2,
    })),
  ]
  const breaks = (index: number) => index > 0 && rows[index].group !== rows[index - 1].group
  const dividers = rows.filter((_row, index) => breaks(index)).length
  const height = 55 + Math.max(1, rows.length) * 40 + dividers * 9 + (rows.length === 7 ? 1 : 0)
  const top = Math.max(10, Math.min(frame.y - 4, innerHeight - height - 10))
  const active = selected >= 0 && selected < rows.length ? selected : -1
  useLayoutEffect(() => {
    if (active < 0) return
    list.current?.querySelector<HTMLElement>('.cap-option.chosen')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <>
      <aside
        ref={list}
        role="menu"
        inert={editing}
        aria-label="Capture actions"
        className="capture-menu"
        style={{ left, top, height }}
      >
        <input
          type="search"
          autoFocus
          value={query}
          placeholder="Send To…"
          aria-label="Send To"
          aria-activedescendant={active >= 0 ? 'capture-option-' + active : undefined}
          onChange={(e) => {
            search(e.target.value)
            select(-1)
            if (list.current) list.current.scrollTop = 0
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !rows.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              const row = rows[Math.max(active, 0)]
              void perform(row.action, row.id)
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const direction = e.key === 'ArrowDown' ? 1 : -1
              select(
                active < 0
                  ? direction === 1
                    ? 0
                    : rows.length - 1
                  : (active + direction + rows.length) % rows.length,
              )
            } else return
            e.stopPropagation()
          }}
        />
        {rows.map(({ key, action, title, id, Icon }, index) => (
          <button
            id={'capture-option-' + index}
            className={
              'cap-option ' +
              action +
              (breaks(index) ? ' section' : '') +
              (active === index ? ' chosen' : '')
            }
            role="menuitem"
            key={key}
            disabled={busy}
            aria-pressed={action === 'library' ? checked : undefined}
            title={
              action === 'library' && automatic
                ? checked
                  ? 'Save when finished. Click to skip this Capture.'
                  : 'Click to save this Capture when finished.'
                : undefined
            }
            onMouseDown={(event) => {
              if (event.button === 0) event.preventDefault()
            }}
            onPointerMove={() => select(index)}
            onPointerLeave={() => select(-1)}
            onClick={() => void perform(action, id)}
          >
            <span className="cap-icon" aria-hidden>
              {id ? (
                <Icon size={17} />
              ) : (
                <SystemSymbol name={action === 'library' && checked ? 'captureSaved' : symbols[action]}>
                  <Icon
                    size={action === 'library' ? 16 : 17}
                    strokeWidth={action === 'library' ? 1.8 : 2.05}
                  />
                </SystemSymbol>
              )}
            </span>
            <span className="truncate">{title}</span>
          </button>
        ))}
        {!rows.length && <small>No results</small>}
      </aside>
      {!!copied && !editing && (
        <div role="status" className="capture-copied" key={copied}>
          Copied Image
        </div>
      )}
    </>
  )
}
