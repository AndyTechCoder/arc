import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, PenLine, Plus } from 'lucide-react'
import type { Boost, Easel, Note } from '../../shared/types'
import { noteFile } from '../../shared/notes'
import { tabById, tabsIn } from '../../shared/workspace'
import { setBoostEnabled } from '../../shared/boost'
import { hostOf } from '../../shared/urls'
import { confirm, execute, shareBoost } from '../browser/actions'
import { focusTab, openURL, peek, previewBoost } from '../browser/navigation'
import { Toggle } from '../common/Controls'
import { TextEntry } from '../common/TextEntry'
import { LibraryRows } from './LibraryRows'
import { BoostIcon, EaselIcon, Favicon } from '../common/Icons'
import { current, get, notifyError, patchWorkspace, request, useUI } from '../store'
import { easelPNG, exportEasel } from '../tools/easelDocument'
import { exportCollection } from '../tools/publish'
import { Empty } from './Library'
import { useTilePreview } from './useTilePreview'

function Thumbnail({ doc }: { doc: Easel }) {
  const [image, show] = useState('')
  useEffect(() => {
    const task = new AbortController()
    const selected =
      doc.thumbnail && doc.objects.find((o) => o.id === doc.thumbnail && o.kind === 'image')
    if (selected && selected.href?.startsWith('arc-media://')) {
      show(selected.href)
      return
    }
    void easelPNG(doc, 380, task.signal)
      .then((src) => {
        if (!task.signal.aborted) show(src)
      })
      .catch((error) => {
        if (!task.signal.aborted) notifyError(error)
      })
    return () => task.abort()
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
        : [
            ...(doc.formats ? [{ id: 'web', label: 'Export as Web Page…' }] : []),
            { id: 'md', label: 'Export as Markdown…' },
          ]),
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
  if (!easel && (result === 'md' || result === 'web'))
    void request('saveFile', noteFile(doc, result === 'web')).catch(notifyError)
}

type Progress = { task: AbortController; title: string; index: number; total: number }

function SavingEasels({ task, title, index, total }: Progress) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="saving-easels"
      aria-labelledby="saving-easels-heading"
      onCancel={(e) => {
        e.preventDefault()
        task.abort()
      }}
    >
      <EaselIcon size={34} />
      <strong id="saving-easels-heading">Saving your Easels…</strong>
      <div className="row">
        <span className="truncate">
          {title
            ? 'Exporting “' + title + '”'
            : index === total
              ? 'Preparing ZIP…'
              : 'Gathering your Easels…'}
        </span>
        <span>
          {index} of {total}
        </span>
      </div>
      <progress max={total} value={index} aria-label="Easels exported" />
      <button onClick={() => task.abort()}>Cancel</button>
    </dialog>
  )
}

const DocumentTile = memo(function DocumentTile({ doc, defer }: { doc: Easel | Note; defer: boolean }) {
  const { button, visible } = useTilePreview(defer)
  const title = doc.title || 'Untitled'
  return (
    <button
      ref={button}
      className="collection-tile document-tile"
      title={doc.title}
      aria-label={title}
      onClick={() => peek('arc://' + doc.type + '/' + doc.id, doc.title)}
      onContextMenu={(e) => {
        e.preventDefault()
        void docMenu(doc)
      }}
    >
      {visible && (
        <>
          {doc.type === 'easel' ? (
            <Thumbnail doc={doc} />
          ) : (
            <span className="note-snippet">{doc.body.slice(0, 250)}</span>
          )}
          <b>
            {doc.type === 'easel' ? <EaselIcon size={16} /> : <FileText size={14} />}
            <span className="truncate">{title}</span>
          </b>
        </>
      )}
    </button>
  )
})

export function Documents({ query }: { query: string }) {
  const source = useUI((s) => s.data.docs)
  const profile = useUI((s) => current(s).profile.id)
  const docs = useMemo(
    () =>
      Object.values(source)
        .filter((d) => d.profileId === profile)
        .sort((a, b) => b.updated - a.updated),
    [profile, source],
  )
  const visible = useMemo(
    () =>
      !query
        ? docs
        : docs.filter((doc) =>
            (doc.title + ' ' + (doc.type === 'note' ? doc.body : '')).toLowerCase().includes(query),
          ),
    [docs, query],
  )
  const easels = useMemo(() => docs.filter((doc): doc is Easel => doc.type === 'easel'), [docs])
  const [exporting, setExport] = useState<Progress>()
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [profile])
  async function save() {
    if (pending.current) return
    const task = new AbortController()
    pending.current = task
    const report = (title: string, index: number, total: number) =>
      setExport({ task, title, index, total })
    report('', 0, easels.length)
    try {
      await exportCollection(easels, { signal: task.signal, report })
    } catch (e) {
      if (!task.signal.aborted) notifyError(e)
    } finally {
      setExport(undefined)
      pending.current = null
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
          {exporting && <SavingEasels {...exporting} />}
          <button className="export-all" onClick={() => void save()} disabled={!!exporting}>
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
            <DocumentTile key={doc.id} doc={doc} defer={visible.length > 32} />
          ))}
        </div>
      )}
    </>
  )
}

export function BoostList({ query }: { query: string }) {
  const data = useUI((s) => s.data)
  const profile = useUI((s) => current(s).profile.id)
  const items = useMemo(
    () =>
      data.boosts.filter(
        (item) =>
          item.profileId === profile &&
          (!query || (item.host + ' ' + item.name).toLowerCase().includes(query)),
      ),
    [data.boosts, profile, query],
  )
  const icons = useMemo(() => {
    const icons = new Map<string, string>()
    for (const space of data.spaces) {
      if (space.profileId !== profile) continue
      for (const tab of tabsIn(data, space))
        for (const page of tabById(data, tab)?.pages ?? [])
          if (page.favicon) icons.set(hostOf(page.url), page.favicon)
    }
    return icons
  }, [profile, data.spaces, data.items, data.profiles])
  const [editing, setEdit] = useState('')
  const returnTo = useRef<Element | null>(null)
  function finishEditing() {
    // Return and Escape replace the field while it still has the keys.
    // On blur, leave focus with the control the user chose instead.
    returnTo.current = document.activeElement?.closest('.boost-row') ?? null
    setEdit('')
  }
  useLayoutEffect(() => {
    returnTo.current?.querySelector<HTMLButtonElement>('.row-info')?.focus({ preventScroll: true })
    returnTo.current = null
  }, [editing])
  function change(id: string, attrs: Partial<Boost>) {
    patchWorkspace((data) => {
      const found = data.boosts.find((b) => b.id === id)
      if (!found) return
      if (attrs.enabled !== undefined) setBoostEnabled(data, id, attrs.enabled)
      if (attrs.name !== undefined) found.name = attrs.name
    })
  }
  async function menu(item: Boost, source: HTMLElement) {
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
    if (result === 'edit') previewBoost(item.id, source)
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
    <LibraryRows
      key={JSON.stringify([profile, query])}
      items={items}
      label="Boosts"
      className="boost-list"
      selected={editing || undefined}
    >
      {(item) => {
        const rename = editing === item.id
        const Info = rename ? 'div' : 'button'
        return (
          <div
            className={'library-row boost-row' + (item.enabled ? '' : ' off')}
            onContextMenu={(e) => {
              e.preventDefault()
              void menu(item, e.currentTarget)
            }}
          >
            <Info
              className="row-info"
              onClick={(e) => {
                if (!editing) previewBoost(item.id, e.currentTarget)
              }}
            >
              <i className="archive-image">
                <Favicon url={'https://' + item.host} favicon={icons.get(item.host)} size={24} />
              </i>
              <span className="truncate">
                {rename ? (
                  <TextEntry
                    label="Boost name"
                    value={item.name}
                    save={(name) => {
                      change(item.id, { name })
                      finishEditing()
                    }}
                    cancel={finishEditing}
                  />
                ) : (
                  item.name
                )}
                <small className="truncate">
                  {item.scriptDraft?.host ?? item.styleDraft?.host ?? item.host}
                  {item.styleDraft && ' · CSS draft'}
                  {item.scriptDraft && ' · JavaScript draft'}
                  {item.sharedBy ? ' · by ' + item.sharedBy : ''}
                </small>
              </span>
            </Info>
            <div className="row-actions">
              <Toggle
                label={'Enable ' + item.name}
                checked={item.enabled}
                onChange={(enabled) => change(item.id, { enabled })}
              />
            </div>
          </div>
        )
      }}
    </LibraryRows>
  )
}
