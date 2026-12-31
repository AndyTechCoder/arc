import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ClipboardEvent,
  type RefObject,
  type ReactNode,
} from 'react'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Link,
  Type,
  ExternalLink,
  Unlink,
  Check,
} from 'lucide-react'
import type { Note } from '../../shared/types'
import { noteImageSize, pngPrefix } from '../../shared/noteImages'
import { toggleMark, type Mark } from '../../shared/easelText'
import {
  editNote,
  insertNoteImage,
  linkAddress,
  linkAt,
  noteParagraphs,
  readNoteText,
  setNoteBlock,
  setNoteLink,
  type NoteBlock,
  type NoteText,
} from '../../shared/richNote'
import { openURL } from '../browser/navigation'
import { IconButton } from '../common/IconButton'
import { patchWorkspace, request, toast, notifyError } from '../store'
import { clipboardPNG } from './noteClipboard'
import { caret, restore, inputChange, type Cursor } from './textCursor'

// Paragraph separators are text nodes too. A DOM selection, an AppKit
// NSRange and a saved edit all use the same UTF-16 offsets. Nothing from
// the source becomes HTML, an image request or a live anchor.
function paint(box: HTMLDivElement, item: NoteText) {
  const rows = noteParagraphs(item)
  if (!rows) {
    box.textContent = item.text
    return
  }
  const tree = document.createDocumentFragment()
  for (const [i, p] of rows.entries()) {
    const line = document.createElement('div')
    if (p.style) line.dataset.paragraph = p.style
    if (p.marker) {
      line.dataset.marker = p.marker
      line.style.marginLeft = 1.65 + p.level * 1.35 + 'em'
    }
    for (const run of p.runs) {
      const span = document.createElement('span')
      if (run.bold) span.style.fontWeight = '700'
      if (run.italic) span.style.fontStyle = 'italic'
      if (run.strikethrough || run.underline || run.url)
        span.style.textDecoration = [
          run.underline || run.url ? 'underline' : '',
          run.strikethrough ? 'line-through' : '',
        ]
          .join(' ')
          .trim()
      if (run.url) {
        span.className = 'note-link'
        span.title = run.url
      }
      if (run.image) {
        const shape = noteImageSize(run.image.png)
        if (shape) {
          span.classList.add('note-picture')
          span.dataset.location = String(run.image.location)
          span.setAttribute('role', 'img')
          span.setAttribute('aria-label', run.image.alt || 'Picture')
          span.style.width = 'min(100%, ' + shape.width + 'px)'
          span.style.aspectRatio = shape.width + ' / ' + shape.height
          span.style.backgroundImage = 'url("' + pngPrefix + run.image.png + '")'
        }
      }
      span.textContent = run.text
      line.append(span)
    }
    if (i < rows.length - 1) line.append('\n')
    if (!line.childNodes.length) line.append(document.createTextNode(''), document.createElement('br'))
    tree.append(line)
  }
  box.replaceChildren(tree)
}

const paragraphs: [NoteBlock, string][] = [
  ['body', 'Text'],
  ['h1', 'Heading 1'],
  ['h2', 'Heading 2'],
  ['h3', 'Heading 3'],
  ['unorderedList', 'Bulleted List'],
  ['orderedList', 'Numbered List'],
]
const marks = [
  ['bold', 'Bold', Bold],
  ['italic', 'Italic', Italic],
  ['underline', 'Underline', Underline],
  ['strikethrough', 'Strikethrough', Strikethrough],
] as const

type Step = { item: NoteText; range: Cursor }
function save(stack: Step[], value: Step) {
  stack.push(value)
  let size = 0
  const pictures = new Set<string>()
  for (let i = stack.length - 1; i >= 0; i--) {
    size += stack[i].item.text.length + 32 * stack[i].item.formats.length
    for (const image of stack[i].item.images ?? []) {
      if (pictures.has(image.png)) continue
      pictures.add(image.png)
      size += image.png.length
    }
    if (size > 4_000_000 || stack.length - i > 80) {
      stack.splice(0, i + 1)
      break
    }
  }
}

export function RichNote({
  doc,
  box,
  pasted,
  children,
}: {
  doc: Note
  box: RefObject<HTMLDivElement | null>
  pasted: boolean
  children: ReactNode
}) {
  const item = useMemo(() => readNoteText(doc), [doc.body, doc.formats, doc.images])
  const latest = useRef(item)
  const undo = useRef<Step[]>(pasted ? [{ item: { text: '', formats: [] }, range: [0, 0] }] : []),
    redo = useRef<Step[]>([])
  const next = useRef<Cursor | undefined>(pasted ? [1, 1] : [0, 0]),
    last = useRef<Cursor>([0, 0])
  const composing = useRef(false)
  const typing = useRef<{ time: number; at: number } | undefined>(undefined)
  const [selected, select] = useState<Cursor>([0, 0])
  const [link, setLink] = useState<{ start: number; end: number; value: string; existing?: string }>()
  const selection = () => {
    const s = window.getSelection()
    const node = box.current
    if (node && s && node.contains(s.anchorNode) && node.contains(s.focusNode)) return caret(node)
    return last.current
  }
  useLayoutEffect(() => {
    latest.current = item
    const node = box.current!
    if (composing.current) return
    const range = next.current ?? selection()
    const y = node.scrollTop
    paint(node, item)
    if (next.current) node.focus({ preventScroll: true })
    if (document.activeElement === node) restore(node, range)
    node.scrollTop = y
    const state = window.getSelection()
    if (range[0] === range[1] && document.activeElement === node && state?.rangeCount) {
      const cursor = state.getRangeAt(0).getBoundingClientRect()
      const view = node.getBoundingClientRect()
      if (cursor.height > 0) {
        if (cursor.top < view.top) node.scrollTop -= view.top - cursor.top + 8
        else if (cursor.bottom > view.bottom - 4) node.scrollTop += cursor.bottom - view.bottom + 8
      }
    }
    last.current = range
    next.current = undefined
    select(range)
  }, [item])
  useLayoutEffect(() => {
    const changed = () => {
      if (composing.current || document.activeElement !== box.current) return
      const range = selection()
      last.current = range
      select((before) => (before[0] === range[0] && before[1] === range[1] ? before : range))
    }
    // A native edit can arrive before selectionchange. Capture the live
    // range before Chromium alters the text and collapses the selection.
    const node = box.current!
    const before = () => {
      if (!composing.current) last.current = selection()
    }
    node.addEventListener('beforeinput', before)
    document.addEventListener('selectionchange', changed)
    return () => {
      node.removeEventListener('beforeinput', before)
      document.removeEventListener('selectionchange', changed)
    }
  }, [])
  function write(updated: NoteText, range: Cursor) {
    next.current = range
    patchWorkspace((data) => {
      const note = data.docs[doc.id]
      if (note?.type !== 'note') return
      note.body = updated.text
      note.formats = updated.formats
      if (!updated.images?.length) delete note.images
      else if (
        note.images?.length === updated.images.length &&
        note.images.every(
          (old, i) => old.png === updated.images![i].png && old.alt === updated.images![i].alt,
        )
      ) {
        // Shifting a picture by one character should send only the new
        // offset in an edit, even for a multi-megabyte imported picture.
        for (const [i, image] of updated.images.entries()) note.images[i].location = image.location
      } else note.images = updated.images
      note.updated = Date.now()
    })
  }
  function change(updated: NoteText, range: Cursor, previous: Cursor, group = false) {
    if (updated === item) return
    const now = performance.now()
    if (
      !group ||
      !typing.current ||
      now - typing.current.time > 800 ||
      previous[0] !== previous[1] ||
      typing.current.at !== previous[0]
    )
      save(undo.current, { item, range: previous })
    typing.current = group ? { time: now, at: range[0] } : undefined
    redo.current = []
    write(updated, range)
  }
  function travel(forward: boolean) {
    const step = (forward ? redo : undo).current.pop()
    if (!step) return
    save((forward ? undo : redo).current, { item, range: selection() })
    typing.current = undefined
    write(step.item, step.range)
  }
  function replace(start: number, end: number, value: string, previous: Cursor, group = false) {
    const after = editNote(item, start, end, value)
    const at = end + after.text.length - item.text.length
    change(after, [at, at], previous, group)
  }
  function input() {
    if (composing.current) return
    const root = box.current!
    const now = root.textContent ?? ''
    if (now === item.text) return
    const { start, end, value } = inputChange(item.text, now, caret(root)[1])
    const picture = item.images?.some(({ location }) => start <= location && location < end)
    // Some editor commands send input alone. If the cached cursor is
    // outside the removed picture, undo should select the restored range.
    const pos = last.current
    const stale = Math.max(...pos) < start || Math.min(...pos) > end
    replace(start, end, value, picture && stale ? [start, end] : pos, !picture && !value.includes('\n'))
  }
  async function pastePicture(file: File, pos: Cursor) {
    const png = await clipboardPNG(file)
    const now = selection()
    if (
      !box.current ||
      document.activeElement !== box.current ||
      latest.current !== item ||
      pos[0] !== now[0] ||
      pos[1] !== now[1]
    )
      return
    const start = Math.min(...pos)
    const result = insertNoteImage(item, start, Math.max(...pos), png)
    if (!result) return toast('This Note doesn’t have room for another picture.')
    change(result, [start + 1, start + 1], pos)
  }
  function copyPicture(e: ClipboardEvent<HTMLDivElement>, cut = false) {
    const pos = selection()
    const start = Math.min(...pos)
    if (Math.max(...pos) !== start + 1) return
    const image = item.images?.find((p) => p.location === start)
    if (!image) return
    e.preventDefault()
    e.stopPropagation()
    void request('capture', { image: pngPrefix + image.png, name: 'Picture', store: false, copy: true })
      .then(() => {
        if (cut && box.current && latest.current === item && document.activeElement === box.current)
          replace(start, start + 1, '', pos)
      })
      .catch(notifyError)
  }
  function mark(type: Mark) {
    const pos = selection()
    change(toggleMark(item, type, Math.min(...pos), Math.max(...pos)), pos, pos)
  }
  function setBlock(type: NoteBlock) {
    const pos = selection()
    change(setNoteBlock(item, Math.min(...pos), Math.max(...pos), type), pos, pos)
  }
  function editLink() {
    const pos = selection()
    let start = Math.min(...pos),
      end = Math.max(...pos)
    const f = linkAt(item, start, end)
    if (f) {
      start = f.location
      end = start + f.length
    }
    const label = item.text.slice(start, end)
    if (start === end || /[\r\n]/.test(label)) return
    setLink({ start, end, value: f?.url ?? linkAddress(label) ?? '', existing: f?.url })
  }
  function finishLink(value?: string) {
    if (!link) return
    const { start, end } = link
    setLink(undefined)
    const after = value === undefined ? item : setNoteLink(item, start, end, value)
    const range: Cursor = [start, end]
    if (after !== item) change(after, range, range)
    else {
      box.current!.focus()
      restore(box.current!, range)
    }
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || composing.current) return
    const mod = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase()
    const pos = selection()
    const a = Math.min(...pos),
      b = Math.max(...pos)
    const markKey =
      mod &&
      !e.altKey &&
      (k === 'b'
        ? 'bold'
        : k === 'i'
          ? 'italic'
          : k === 'u'
            ? 'underline'
            : k === 'x' && e.shiftKey
              ? 'strikethrough'
              : undefined)
    if (mod && k === 'z') travel(e.shiftKey)
    else if (mod && k === 'k') editLink()
    else if (markKey && a < b) mark(markKey)
    else if (k === 'enter' && !mod) replace(a, b, '\n', pos)
    else if (!mod && !e.altKey && a === b && k === 'backspace' && item.text[a - 1] === '\n')
      replace(a - 1, a, '', pos)
    else if (!mod && !e.altKey && a === b && k === 'delete' && item.text[b] === '\n')
      replace(b, b + 1, '', pos)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const a = Math.min(...selected),
    b = Math.max(...selected)
  useLayoutEffect(() => {
    for (const span of box.current?.querySelectorAll<HTMLElement>('.note-picture') ?? []) {
      const location = Number(span.dataset.location)
      span.classList.toggle('selected', a <= location && location < b)
    }
  }, [item, a, b])
  const hasText = b > a
  const on = (type: string) =>
    item.formats.some((f) => f.type === type && f.location <= a && f.location + f.length >= b)
  const paragraph = paragraphs.find(([type]) => on(type))?.[0] ?? 'body'
  return (
    <>
      <div
        ref={box}
        className="rich-editor rich-note"
        role="textbox"
        aria-label="Note"
        aria-multiline
        aria-placeholder="Your best ideas here"
        data-empty={item.text ? undefined : ''}
        spellCheck
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        onInput={input}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => {
          composing.current = false
          input()
        }}
        onBlur={() => {
          if (composing.current) {
            composing.current = false
            input()
          }
        }}
        onKeyDown={key}
        onCopy={(e) => copyPicture(e)}
        onCut={(e) => copyPicture(e, true)}
        onMouseDown={(e) => {
          // A click inside Chromium's current selection can collapse it
          // after the click handler, losing the picture before Copy or Cut.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
          if ((e.target as Element).closest('.note-picture.selected')) e.preventDefault()
        }}
        onClick={(e) => {
          const picture = (e.target as Element).closest<HTMLElement>('.note-picture')
          if (picture && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
            const at = Number(picture.dataset.location)
            e.currentTarget.focus()
            restore(e.currentTarget, [at, at + 1])
            return
          }
          const anchor = (e.target as Element).closest<HTMLElement>('.note-link')
          const url = anchor && linkAddress(anchor.title)
          if (!url) return
          if (e.metaKey || e.ctrlKey) openURL(url)
          else if (window.getSelection()?.isCollapsed) editLink()
        }}
        onDrop={(e) => {
          e.stopPropagation()
          e.preventDefault()
        }}
        onPaste={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const pos = selection()
          const start = Math.min(...pos),
            end = Math.max(...pos)
          const picture = e.clipboardData.files[0]
          if (picture?.type === 'image/png') {
            void pastePicture(picture, pos).catch(notifyError)
            return
          }
          const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
          const dest = linkAddress(text)
          if (start !== end && dest && !/[\r\n]/.test(item.text.slice(start, end))) {
            change(setNoteLink(item, start, end, dest), pos, pos)
          } else if (text) replace(start, end, text, pos)
        }}
      />
      {link ? (
        <form
          className="note-tools rich-note-link"
          aria-label="Edit link"
          onSubmit={(e) => {
            e.preventDefault()
            if (linkAddress(link.value)) finishLink(link.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              finishLink()
            }
          }}
        >
          <input
            aria-label="Link address"
            autoFocus
            autoComplete="off"
            placeholder="Enter URL"
            value={link.value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setLink({ ...link, value: e.target.value })}
          />
          {link.existing && (
            <>
              <IconButton
                label="Open link"
                onClick={() => {
                  finishLink()
                  openURL(link.existing!)
                }}
              >
                <ExternalLink size={16} />
              </IconButton>
              <IconButton label="Remove link" onClick={() => finishLink('')}>
                <Unlink size={16} />
              </IconButton>
            </>
          )}
          <IconButton type="submit" label="Apply link" disabled={!linkAddress(link.value)}>
            <Check size={16} />
          </IconButton>
        </form>
      ) : (
        <div
          role="toolbar"
          aria-label="Note formatting"
          className="note-tools rich-note-tools"
          onMouseDown={(e) => {
            if ((e.target as Element).closest('button')) e.preventDefault()
          }}
        >
          <label className="icon-btn rich-note-style">
            <Type size={17} />
            <select
              aria-label="Paragraph style"
              value={paragraph}
              onChange={(e) => setBlock(e.target.value as NoteBlock)}
            >
              {paragraphs.map(([type, name]) => (
                <option key={type} value={type}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {marks.map(([type, title, Icon]) => (
            <IconButton
              label={title}
              aria-pressed={on(type)}
              key={type}
              disabled={!hasText}
              onClick={() => mark(type)}
            >
              <Icon size={16} />
            </IconButton>
          ))}
          <IconButton
            label="Link"
            disabled={!linkAt(item, a, b) && (!hasText || /[\r\n]/.test(item.text.slice(a, b)))}
            onClick={editLink}
          >
            <Link size={16} />
          </IconButton>
          {children}
        </div>
      )}
    </>
  )
}
