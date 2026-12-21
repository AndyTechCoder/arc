import { useEffect, useState } from 'react'
import { Download, FileText, PenLine, Plus } from 'lucide-react'
import type { Boost, Easel, Note } from '../../shared/types'
import { tabsIn } from '../../shared/workspace'
import { setBoostEnabled } from '../../shared/boost'
import { hostOf } from '../../shared/urls'
import { confirm, editBoost, execute, shareBoost } from '../browser/actions'
import { focusTab, openURL, peek } from '../browser/navigation'
import { LineEdit, Toggle } from '../common/Controls'
import { BoostIcon, EaselIcon, Favicon } from '../common/Icons'
import { current, get, notifyError, patchWorkspace, request, useUI } from '../store'
import { easelPNG, exportEasel } from '../tools/easelDocument'
import { exportCollection } from '../tools/publish'
import { Empty } from './Library'

function Thumbnail({ doc }: { doc: Easel }) {
  const [image, show] = useState('')
  useEffect(() => {
    let live = true
    const selected =
      doc.thumbnail && doc.objects.find((o) => o.id === doc.thumbnail && o.kind === 'image')
    if (selected && selected.href?.startsWith('arc-media://')) {
      show(selected.href)
      return
    }
    void easelPNG(doc, 380)
      .then((src) => {
        if (live) show(src)
      })
      .catch(notifyError)
    return () => {
      live = false
    }
  }, [doc])
  return image ? <img src={image} alt="" draggable={false} /> : <EaselIcon size={25} />
}
async function docMenu(doc: Easel | Note) {
  const easel = doc.type === 'easel'
  const result = await request('menu', {
    items: [
      { id: 'open', label: 'Open in Tab' },
      ...(easel
        ? [
            { id: 'web', label: 'Export as Web Page…' },
            { id: 'image', label: 'Export as Image…' },
          ]
        : [{ id: 'md', label: 'Export as Markdown…' }]),
      {},
      { id: 'delete', label: 'Delete…' },
    ],
  })
  if (!result) return
  if (result === 'open') {
    const url = 'arc://' + doc.type + '/' + doc.id
    const existing = Object.values(get().data.items).find(
      (item) => item.kind === 'tab' && item.pages.some((p) => p.url === url),
    )
    if (existing) focusTab(existing.id)
    else openURL(url, { title: doc.title })
  }
  if (result === 'delete')
    confirm(
      'Delete “' + (doc.title || 'Untitled') + '”?',
      'This removes the document and its tabs from your Spaces.',
      'Delete',
      'document',
      doc.id,
    )
  if (easel && (result === 'web' || result === 'image'))
    void exportEasel(doc, result === 'web').catch(notifyError)
  if (!easel && result === 'md')
    void request('saveFile', {
      name: (doc.title || 'Untitled') + '.md',
      data: '# ' + doc.title + '\n\n' + doc.body,
    }).catch(notifyError)
}

export function Documents({ query }: { query: string }) {
  const s = useUI()
  const profile = current(s).profile.id
  const docs = Object.values(s.data.docs)
    .filter((d) => d.profileId === profile)
    .sort((a, b) => b.updated - a.updated)
  const visible = docs.filter((doc) =>
    (doc.title + ' ' + (doc.type === 'note' ? doc.body : '')).toLowerCase().includes(query),
  )
  const easels = docs.filter((doc): doc is Easel => doc.type === 'easel')
  const [exporting, setExport] = useState(false)
  async function save() {
    setExport(true)
    try {
      await exportCollection(easels)
    } catch (e) {
      notifyError(e)
    } finally {
      setExport(false)
    }
  }
  return (
    <>
      <div className="document-links">
        <button onClick={() => execute('newEasel')}>
          <Plus size={13} />
          New Easel
        </button>
        <button onClick={() => execute('newNote')}>
          <Plus size={13} />
          New Note
        </button>
      </div>
      {!!easels.length && (
        <div className="easel-export">
          <EaselIcon size={23} />
          <strong>Your Easels are yours to keep</strong>
          <button className="export-all" onClick={() => void save()} disabled={exporting}>
            <Download size={14} />
            {exporting ? 'Preparing…' : 'Export All Easels'}
          </button>
        </div>
      )}
      {!visible.length ? (
        <Empty
          icon={<PenLine size={39} />}
          title={query ? 'No matching documents' : 'Nothing here yet!'}
        >
          Your Easels and Notes will be here when you need them.
        </Empty>
      ) : (
        <div className="collection-grid">
          {visible.map((doc) => (
            <button
              key={doc.id}
              className="collection-tile document-tile"
              title={doc.title}
              onClick={() => peek('arc://' + doc.type + '/' + doc.id, doc.title)}
              onContextMenu={(e) => {
                e.preventDefault()
                void docMenu(doc)
              }}
            >
              {doc.type === 'easel' ? (
                <Thumbnail doc={doc} />
              ) : (
                <span className="note-snippet">{doc.body.slice(0, 250)}</span>
              )}
              <b>
                {doc.type === 'easel' ? <EaselIcon size={16} /> : <FileText size={14} />}
                <span className="truncate">{doc.title || 'Untitled'}</span>
              </b>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function openBoost(item: Boost) {
  const data = get().data
  const candidates = new Set(
    data.spaces.filter((sp) => sp.profileId === item.profileId).flatMap((sp) => tabsIn(data, sp)),
  )
  const tab = Object.values(data.items).find(
    (t) => candidates.has(t.id) && t.kind === 'tab' && t.pages.some((p) => hostOf(p.url) === item.host),
  )
  if (tab?.kind === 'tab') focusTab(tab.id, tab.pages.find((p) => hostOf(p.url) === item.host)?.id)
  else openURL('https://' + item.host)
  if (current().profile.id === item.profileId) editBoost(item.id)
}

export function BoostList({ query }: { query: string }) {
  const s = useUI()
  const profile = current(s).profile.id
  const items = s.data.boosts.filter(
    (item) => item.profileId === profile && (item.host + ' ' + item.name).toLowerCase().includes(query),
  )
  const [editing, setEdit] = useState('')
  function change(id: string, attrs: Partial<Boost>) {
    patchWorkspace((data) => {
      const found = data.boosts.find((b) => b.id === id)
      if (!found) return
      if (attrs.enabled !== undefined) setBoostEnabled(data, id, attrs.enabled)
      if (attrs.name !== undefined) found.name = attrs.name
    })
  }
  async function menu(item: Boost) {
    const result = await request('menu', {
      items: [
        { id: 'edit', label: 'Edit Boost' },
        { id: 'share', label: 'Share Boost…' },
        { id: 'rename', label: 'Rename…' },
        { id: 'toggle', label: item.enabled ? 'Turn Off' : 'Turn On' },
        {},
        { id: 'delete', label: 'Delete…' },
      ],
    })
    if (result === 'edit') openBoost(item)
    else if (result === 'share') shareBoost(item.id)
    else if (result === 'toggle') change(item.id, { enabled: !item.enabled })
    else if (result === 'rename') setEdit(item.id)
    else if (result === 'delete')
      confirm(
        'Delete “' + item.name + '”?',
        'The website will return to its original appearance.',
        'Delete Boost',
        'boost',
        item.id,
      )
  }
  if (!items.length)
    return (
      <Empty icon={<BoostIcon size={39} />} title={query ? 'No matching Boosts' : 'No Boosts yet'}>
        Give a website a new look with a Boost.
      </Empty>
    )
  return (
    <div className="boost-list">
      {items.map((item) => {
        const page = Object.values(s.data.items)
          .flatMap((v) => (v.kind === 'tab' ? v.pages : []))
          .find((p) => hostOf(p.url) === item.host && p.favicon)
        return (
          <div
            key={item.id}
            className={'library-row boost-row' + (item.enabled ? '' : ' off')}
            onContextMenu={(e) => {
              e.preventDefault()
              void menu(item)
            }}
          >
            <button
              className="row-info"
              onClick={() => {
                if (!editing) openBoost(item)
              }}
            >
              <i className="archive-image">
                <Favicon url={'https://' + item.host} favicon={page?.favicon} size={24} />
              </i>
              <span className="truncate">
                {editing === item.id ? (
                  <LineEdit
                    label="Boost name"
                    value={item.name}
                    save={(name) => {
                      change(item.id, { name })
                      setEdit('')
                    }}
                    cancel={() => setEdit('')}
                  />
                ) : (
                  item.name
                )}
                <small className="truncate">
                  {item.host}
                  {item.sharedBy ? ' · by ' + item.sharedBy : ''}
                </small>
              </span>
            </button>
            <div className="row-actions">
              <Toggle
                label={'Enable ' + item.name}
                checked={item.enabled}
                onChange={(enabled) => change(item.id, { enabled })}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
