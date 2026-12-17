import { useRef, useState, type KeyboardEvent } from 'react'
import { Bold, Code, Download, Heading2, Italic, Link, List, Pencil, Text } from 'lucide-react'
import { noteMarkdown, noteName } from '../../shared/notes'
import type { Easel, Note, ID } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { patchWorkspace, request } from '../store'
import { IconButton } from '../common/Controls'
import { openURL } from '../browser/navigation'
import { EaselEditor } from './Easel'

export function renameDocument(id: ID, name: string) {
  patchWorkspace((data) => {
    const doc = data.docs[id]
    if (!doc) return
    doc.title = name.slice(0, 200)
    doc.updated = Date.now()
    const url = 'arc://' + doc.type + '/' + id
    for (const item of Object.values(data.items)) {
      if (item.kind !== 'tab') continue
      for (const page of item.pages)
        if (page.url === url) {
          page.title = doc.title
          if (page.home) page.home.title = doc.title
        }
    }
  })
}

function Preview({ body }: { body: string }) {
  return (
    <div className="note-preview">
      {body.split('\n').map((line, i) => {
        if (line.startsWith('## ')) return <h2 key={i}>{line.slice(3)}</h2>
        if (line.startsWith('# ')) return <h1 key={i}>{line.slice(2)}</h1>
        const text = line.replace(/^- /, '• ')
        return (
          <div key={i}>
            {text
              .split(/(\*\*.+?\*\*|_.+?_|\x60.+?\x60|\[.+?\]\(https?:\/\/[^ )]+\))/g)
              .map((chunk, j) => {
                if (chunk.startsWith('**')) return <strong key={j}>{chunk.slice(2, -2)}</strong>
                if (chunk.startsWith('_') && chunk.endsWith('_'))
                  return <i key={j}>{chunk.slice(1, -1)}</i>
                if (chunk.startsWith('\x60')) return <code key={j}>{chunk.slice(1, -1)}</code>
                const link = chunk.match(/^\[(.+?)\]\((.+?)\)$/)
                if (link && webURL(link[2]))
                  return (
                    <button className="note-link" key={j} onClick={() => openURL(link[2])}>
                      {link[1]}
                    </button>
                  )
                return chunk
              })}
            {line ? '' : <br />}
          </div>
        )
      })}
    </div>
  )
}

function NoteEditor({ doc }: { doc: Note }) {
  const ref = useRef<HTMLTextAreaElement>(null)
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
            if (e.key === 'Enter') ref.current?.focus()
          }}
        />
        {preview ? (
          <Preview body={doc.body} />
        ) : (
          <textarea
            ref={ref}
            autoFocus
            aria-label="Note"
            placeholder="Your best ideas, here…"
            value={doc.body}
            onKeyDown={key}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </div>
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
        <IconButton
          label="Export Note"
          onClick={() =>
            void request('saveFile', {
              name: noteName(doc.title) + '.md',
              data: noteMarkdown(doc),
            })
          }
        >
          <Download size={16} />
        </IconButton>
      </div>
    </div>
  )
}

export function DocumentPage({ doc }: { doc: Easel | Note }) {
  return doc.type === 'easel' ? <EaselEditor doc={doc} /> : <NoteEditor doc={doc} />
}
