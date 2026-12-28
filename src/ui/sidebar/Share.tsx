import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Columns2,
  Gift,
  Folder,
  Layers3,
  Rows2,
  Share as ShareIcon,
} from 'lucide-react'
import type { ID } from '../../shared/types'
import {
  collectLinks,
  collectionHTML,
  collectionLink,
  linksIn,
  readCollection,
} from '../../shared/sharing'
import { importInto, importPlan, type ImportItem } from '../../shared/transfer'
import { displayURL } from '../../shared/urls'
import { current, dismiss, notifyError, organize, request, selectInWindow, toast, useUI } from '../store'
import { Modal } from '../common/Controls'
import { copyText, projectURL, shareLink } from '../browser/actions'
import { openURL } from '../browser/navigation'
import { Favicon } from '../common/Icons'
import { SymbolMark } from '../common/SymbolMark'

export function GiftDialog() {
  return (
    <Modal label="Gift Arc to a Friend" className="share-group gift">
      <div className="share-mark">
        <Gift size={30} />
      </div>
      <h2>Gift Arc to a Friend</h2>
      <p>Share the link to Arc Rebuilt, an independent browser for Mac and Linux.</p>
      <input
        className="field"
        aria-label="Project link"
        value={projectURL}
        readOnly
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        <button
          className="secondary"
          onClick={(e) => {
            const { left, width, bottom } = e.currentTarget.getBoundingClientRect()
            void shareLink(projectURL, { x: left + width / 2, y: bottom }).catch(notifyError)
          }}
        >
          Share…
        </button>
        <button
          className="primary"
          autoFocus
          onClick={() => {
            void copyText(projectURL, 'Link Copied').then((copied) => {
              if (copied) dismiss()
            })
          }}
        >
          Copy Link
        </button>
      </div>
    </Modal>
  )
}

export function ShareDialog({ ids, space }: { ids: ID[]; space?: ID }) {
  const currentData = useUI((s) => s.data)
  const [group] = useState(() => collectLinks(currentData, ids, space))
  const link = collectionLink(group)
  const pages = linksIn(group.items)
  const title = group.kind === 'Tabs' ? ids.length + ' Items' : group.kind
  const copy = () => {
    if (!link) return
    dismiss()
    copyText(link, 'Copied ' + (group.kind === 'Tabs' ? 'Shared' : group.kind) + ' URL')
  }
  async function save() {
    const name = group.name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 100)
    if (await request('saveFile', { name: name + '.html', data: collectionHTML(group) })) {
      dismiss()
      toast('Saved ' + title)
    }
  }
  return (
    <Modal label={'Share ' + title} className="share-group">
      <div className="share-mark">
        <ShareIcon size={29} />
      </div>
      <h2>Share {title}</h2>
      <p>
        {pages.length
          ? 'Anyone with this link can see these web addresses and titles. Paste the link into Arc Rebuilt or save a file for any browser.'
          : 'There are no website links to share.'}
      </p>
      {!!pages.length && (
        <details>
          <summary>
            {pages.length} {pages.length === 1 ? 'link' : 'links'} included
          </summary>
          <div>
            {pages.map((page, i) => (
              <div key={i} title={page.title}>
                {page.url}
              </div>
            ))}
          </div>
        </details>
      )}
      {!!pages.length && !link && <p>This collection is too large for a link. Save a file instead.</p>}
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        {!!pages.length && (
          <button
            className={link ? 'secondary' : 'primary'}
            onClick={() => void save().catch(notifyError)}
          >
            Save HTML…
          </button>
        )}
        {link && (
          <button autoFocus className="primary" onClick={copy}>
            Copy Link to {title}
          </button>
        )}
      </div>
    </Modal>
  )
}
function SharedItems({ items }: { items: ImportItem[] }) {
  return (
    <>
      {items.map((item, i) =>
        item.type === 'group' ? (
          <section key={i}>
            <h3>
              {item.icon ? <SymbolMark icon={item.icon} size={18} /> : <Folder size={18} />}
              {item.name}
            </h3>
            <SharedItems items={item.children} />
          </section>
        ) : (
          <div key={i}>
            {item.pages.length > 1 && item.name && (
              <h3 className="shared-split-title">
                {item.vertical ? <Rows2 size={16} /> : <Columns2 size={16} />}
                {item.name}
              </h3>
            )}
            <div className="shared-links">
              {item.pages.map((page, j) => (
                <button key={j} onClick={() => openURL(page.url)} title={page.url}>
                  <Favicon url={page.url} icon={page.pane?.icon} size={21} />
                  <span>
                    <b className="truncate">
                      {(item.pages.length === 1 && item.name) || page.pane?.name || page.title}
                    </b>
                    <small className="truncate">{displayURL(page.url)}</small>
                  </span>
                  <ArrowUpRight size={16} />
                </button>
              ))}
            </div>
          </div>
        ),
      )}
    </>
  )
}

export function SharedPage({ url }: { url: string }) {
  const collection = useMemo(() => readCollection(url), [url])
  const [added, setAdded] = useState(false)
  const blank = useUI((s) => s.options.mode === 'blank')
  if (!collection)
    return (
      <div className="internal shared-page">
        <main>
          <h1>This link is incomplete.</h1>
          <p>Try copying the entire link again.</p>
        </main>
      </div>
    )
  const { kind, name, items, pinnedCount, theme, icon } = collection
  const Icon = kind === 'Folder' ? Folder : kind === 'Split View' ? Columns2 : Layers3
  function add() {
    if (added) return
    organize(kind === 'Space' ? 'Add Shared Space' : 'Add Shared Tabs', (s) => {
      if (kind === 'Space') {
        const pinned = pinnedCount ?? items.length
        const inserted = importPlan(
          s.data,
          {
            source: 'Bookmarks',
            skipped: 0,
            spaces: [
              {
                name,
                icon: icon ?? '',
                theme,
                profile: '',
                favorites: [],
                pinned: items.slice(0, pinned),
                today: items.slice(pinned),
              },
            ],
          },
          current(s).profile.id,
          [0],
        )
        s.data.lastSpaceId = inserted.inserted[0]
        selectInWindow(s, null, inserted.inserted[0])
      } else {
        const importer = importInto(s.data, s.spaceId)
        for (const item of items) importer.add(item, 'pinned')
        s.layout.collapsed[s.spaceId] = false
      }
    })
    setAdded(true)
    toast('Added to Sidebar', 'Undo', 'undo')
  }
  return (
    <div
      className="internal shared-page"
      style={
        theme?.colors[0] ? ({ '--shared-tint': theme.colors[0] } as React.CSSProperties) : undefined
      }
    >
      <main>
        <header>
          {icon ? (
            <span className="shared-icon" aria-hidden>
              <SymbolMark icon={icon} size={28} />
            </span>
          ) : (
            <Icon size={28} />
          )}
          <span>Shared {kind}</span>
        </header>
        <h1>{name}</h1>
        {!blank && (
          <button className="primary" disabled={added} onClick={add}>
            {added ? (
              <>
                <Check size={15} /> Added
              </>
            ) : (
              'Add to Sidebar'
            )}
          </button>
        )}
        {kind === 'Space' && pinnedCount !== undefined && pinnedCount < items.length ? (
          <>
            <SharedItems items={items.slice(0, pinnedCount)} />
            <h3 className="shared-today">Today</h3>
            <SharedItems items={items.slice(pinnedCount)} />
          </>
        ) : (
          <SharedItems items={items} />
        )}
      </main>
    </div>
  )
}
