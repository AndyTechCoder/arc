import { useState } from 'react'
import {
  Check,
  Circle,
  Copy,
  Download,
  Library,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
} from 'lucide-react'
import type { Page } from '../../shared/types'
import type { Box, CaptureLayout } from '../../shared/capture'
import { current, dismiss, isMac, notifyError, request, toast, useUI } from '../store'
import { captureName, saveCapture, sendToEasel } from './captureActions'
import { EaselIcon } from '../common/Icons'

export function CaptureMenu({
  page,
  frame,
  image,
  centered,
  layout,
  edit,
  retake,
}: {
  page: Page
  frame: Box
  image: string
  centered?: boolean
  layout?: CaptureLayout
  edit: () => void
  retake: () => void
}) {
  const s = useUI()
  const [query, search] = useState('')
  const [busy, wait] = useState(false)
  const [saved, setSaved] = useState(false)
  const incognito = s.options.mode === 'incognito'
  const x = frame.x + frame.width + (centered ? 14 : 8.5)
  const matches = (title: string) => title.toLowerCase().includes(query.toLowerCase())
  const destinations = Object.values(s.data.docs).filter(
    (d) => d.type === 'easel' && d.profileId === current(s).profile.id && matches(d.title),
  )
  const left = x + 282 < innerWidth ? x : frame.x > 290 ? frame.x - 281.5 : innerWidth - 284
  const top = Math.max(10, Math.min(frame.y - 4, innerHeight - 365))
  async function perform(action: string, id?: string) {
    if (busy) return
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
      if (action === 'save') {
        const data = Uint8Array.from(atob(image.split(',')[1]), (c) => c.charCodeAt(0))
        if (await request('saveFile', { name: captureName(page) + '.png', data })) {
          dismiss()
          toast('Capture saved')
        }
      }
      if (action === 'share')
        await request('shareCapture', { image, point: { x: left + 25, y: top + 195 } })
      if (action === 'library' && !saved) {
        await saveCapture(image, page, { store: true, layout })
        setSaved(true)
        toast('Saved to Library', 'View', 'media')
      }
      if (action === 'copy') {
        await saveCapture(image, page, { copy: true })
        dismiss()
        toast('Screenshot Copied to Clipboard')
      }
      if (action === 'easel') await sendToEasel(image, page, id, layout)
    } catch (e) {
      notifyError(e)
    } finally {
      wait(false)
    }
  }
  const actions = [
    ...(!incognito ? [['library', 'Save to Library', Library] as const] : []),
    ['copy', 'Copy', Copy],
    ['save', 'Save…', Download],
    ...(isMac() ? [['share', 'Share…', MessageCircle] as const] : []),
    ['edit', 'Edit', Pencil],
    ['retake', 'Retake', RotateCcw],
    ...(!incognito ? [['easel', 'New Easel', Plus] as const] : []),
  ] as const
  const filtered = actions.filter(([, title]) => matches(title))
  return (
    <aside role="menu" aria-label="Capture actions" className="capture-menu" style={{ left, top }}>
      <input
        type="search"
        value={query}
        placeholder="Send To…"
        aria-label="Send To"
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (filtered.length) void perform(filtered[0][0])
            else if (!incognito && destinations[0]) void perform('easel', destinations[0].id)
          }
        }}
      />
      {filtered.map(([action, title, Icon]) => (
        <button
          className={'cap-option ' + action}
          role="menuitem"
          key={action}
          disabled={busy || (action === 'library' && saved)}
          onClick={() => void perform(action)}
        >
          <Icon size={17} />
          {title}
          {action === 'library' && (saved ? <Check size={14} /> : <Circle size={13} />)}
        </button>
      ))}
      {!incognito &&
        destinations.map((doc) => (
          <button
            role="menuitem"
            className="cap-option"
            key={doc.id}
            onClick={() => void perform('easel', doc.id)}
          >
            <EaselIcon size={17} />
            <span className="truncate">{doc.title}</span>
          </button>
        ))}
      {!filtered.length && (incognito || !destinations.length) && <small>No results</small>}
    </aside>
  )
}
