import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Bold, Code, Download, Heading2, Italic, Link, List, Pencil, Text } from 'lucide-react'
import { noteFile } from '../../shared/notes'
import type { Easel, Note, ID } from '../../shared/types'
import { notePreview, noteLink } from '../../shared/noteMarkup'
import { imageSlot } from '../../shared/noteImages'
import { clipboardPNG } from './noteClipboard'
import { patchWorkspace, request, notifyError } from '../store'
import { IconButton } from '../common/Controls'
import { openURL } from '../browser/navigation'
import { EaselEditor } from './Easel'
import { RichNote } from './RichNote'
import { rename } from './easelDocument'

export function renameDocument(id: ID, name: string) {
  patchWorkspace((data) => rename(data, id, name))
}

function Preview({ body }: { body: string }) {
  const lines = notePreview(body)
  return (
    <div className="note-preview">
      {lines
        ? lines.map(({ tag: Tag, runs }, i) => (
            <Tag key={i}>
              {runs.length === 0 && <br />}
              {runs.map((run, j) => {
                if (typeof run === 'string') return run
                if (run.kind === 'link')
                  return (
                    <button
                      className="note-link"
                      key={j}
                      title={run.url}
                      onClick={() => openURL(run.url)}
                    >
                      {run.text}
                    </button>
                  )
                if (run.kind === 'bold') return <strong key={j}>{run.text}</strong>
                if (run.kind === 'italic') return <i key={j}>{run.text}</i>
                return <code key={j}>{run.text}</code>
              })}
            </Tag>
          ))
        : body}
    </div>
  )
}

function NoteEditor({ doc }: { doc: Note }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const rich = useRef<HTMLDivElement>(null)
  const pasted = useRef(false)
  const [preview, setPreview] = useState(false)
  function change(text: string) {
    patchWorkspace((data) => {
      const item = data.docs[doc.id]
      if (item?.type !== 'note') return
      item.body = text
      item.updated = Date.now()
    })
  }
  function wrap(left: string, right = left) {
    const area = ref.current
    if (!area) return
    const { selectionStart: start, selectionEnd: end } = area
    const value = area.value.slice(start, end)
    area.focus()
    document.execCommand('insertText', false, left + value + right)
    area.setSelectionRange(start + left.length, end + left.length)
  }
  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const { value, selectionStart: start, selectionEnd: end } = e.currentTarget
    if (e.defaultPrevented) return
    const picture = e.clipboardData.files[0]
    if (!value && picture?.type === 'image/png') {
      e.preventDefault()
      e.stopPropagation()
      const area = e.currentTarget
      void clipboardPNG(picture)
        .then((png) => {
          if (!area.isConnected || area !== document.activeElement || area.value) return
          patchWorkspace((data) => {
            const item = data.docs[doc.id]
            if (item?.type !== 'note' || item.body || item.formats) return
            pasted.current = true
            item.body = imageSlot
            item.formats = []
            item.images = [{ location: 0, png }]
            item.updated = Date.now()
          })
        })
        .catch(notifyError)
      return
    }
    if (start === end) return
    const link = noteLink(value.slice(start, end), e.clipboardData.getData('text/plain'))
    // Chromium records this as one edit, including the original selection.
    if (link && document.execCommand('insertText', false, link)) e.preventDefault()
  }
  function key(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!e.ctrlKey && !e.metaKey) return
    if (['b', 'i', 'k'].includes(e.key)) {
      e.preventDefault()
      if (e.key === 'b') wrap('**')
      if (e.key === 'i') wrap('_')
      if (e.key === 'k') wrap('[', '](https://)')
    }
  }
  return (
    <div className="note-editor">
      <div className="note-inner">
        <input
          className="note-title"
          aria-label="Note title"
          placeholder="Untitled Note"
          value={doc.title}
          onChange={(e) => renameDocument(doc.id, e.target.value)}
          onFocus={(e) => {
            if (e.target.value === 'Untitled Note') e.target.select()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (rich.current ?? ref.current)?.focus()
          }}
        />
        {doc.formats ? (
          <RichNote key={doc.id} doc={doc} box={rich} pasted={pasted.current}>
            <ExportNote doc={doc} />
          </RichNote>
        ) : preview ? (
          <Preview body={doc.body} />
        ) : (
          <textarea
            ref={ref}
            autoFocus
            aria-label="Note"
            placeholder="Your best ideas, here…"
            value={doc.body}
            onKeyDown={key}
            onPaste={paste}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </div>
      {!doc.formats && (
        <div className="note-tools">
          {!preview && (
            <>
              <IconButton label="Heading" onClick={() => wrap('## ', '')}>
                <Heading2 size={17} />
              </IconButton>
              <IconButton label="Bold" onClick={() => wrap('**')}>
                <Bold size={16} />
              </IconButton>
              <IconButton label="Italic" onClick={() => wrap('_')}>
                <Italic size={16} />
              </IconButton>
              <IconButton label="Code" onClick={() => wrap('\x60')}>
                <Code size={16} />
              </IconButton>
              <IconButton label="List" onClick={() => wrap('- ', '')}>
                <List size={16} />
              </IconButton>
              <IconButton label="Link" onClick={() => wrap('[', '](https://)')}>
                <Link size={16} />
              </IconButton>
            </>
          )}
          <IconButton
            label={preview ? 'Edit Note' : 'Preview Markdown'}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <Pencil size={16} /> : <Text size={17} />}
          </IconButton>
          <ExportNote doc={doc} />
        </div>
      )}
    </div>
  )
}

function ExportNote({ doc }: { doc: Note }) {
  return (
    <IconButton label="Export Note" onClick={() => void request('saveFile', noteFile(doc))}>
      <Download size={16} />
    </IconButton>
  )
}

export function DocumentPage({ doc }: { doc: Easel | Note }) {
  return doc.type === 'easel' ? (
    <EaselEditor key={doc.id} doc={doc} />
  ) : (
    <NoteEditor key={doc.id} doc={doc} />
  )
}
