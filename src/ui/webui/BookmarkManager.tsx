import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { EllipsisVertical } from 'lucide-react'
import type { Page } from '../../shared/types'
import { bookmarkURL } from '../../shared/webUI'
import { webURL } from '../../shared/urls'
import type { BookmarkEdit, BookmarkNode, BookmarkPosition } from '../../shared/bookmarks'
import { distinctBookmarks, indexBookmarks, shownBookmarks } from '../../shared/bookmarkTree'
import { current, notifyError, request, useUI } from '../store'
import { HistoryShield } from '../browser/HistoryShield'
import { openURL, openWebUI } from '../browser/navigation'
import { useWebUI, WebDrawer, WebHeader } from './WebUI'
import { SettingsDialog, SettingsSurface } from './SettingsDialog'
import { openVisits, SelectedHeader } from './HistorySelection'
import {
  BookmarkEditor,
  BookmarkMenu,
  type BookmarkDraft,
  type BookmarkMenuEntry,
  type BookmarkPopup,
} from './BookmarkControls'
import { BookmarkFolders, BookmarkList } from './BookmarkRows'
import { useBookmarkDrag } from './BookmarkDrag'
import { useBookmarks } from './useBookmarks'
import { useBookmarkSelection } from './useBookmarkSelection'

type Props = { page: Page; view: { folder: string; query: string }; visible: boolean }
type Clipboard = { text: string; ids: Set<string>; revision: number; cut: boolean }
type Confirmation = { rows: BookmarkNode[]; revision: number; remove: boolean }
const links = (items: BookmarkNode[]) =>
  items.flatMap((item) => (item.url ? [item] : (item.children?.filter((child) => !!child.url) ?? [])))

export function BookmarkManager(props: Props) {
  const profileId = useUI((s) => current(s).profile.id)
  return <ProfileBookmarks key={profileId} profileId={profileId} {...props} />
}

function ProfileBookmarks({ page, view, visible, profileId }: Props & { profileId: string }) {
  const allowed = useUI((s) => ['browser', 'blank'].includes(s.options.mode))
  const prefix = useId()
  const [draft, setDraft] = useState<BookmarkDraft>()
  const [popup, showMenu] = useState<BookmarkPopup>()
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [raised, raise] = useState(false)
  const [width, resize] = useState(256)
  const [clip, setClip] = useState<Clipboard>()
  const split = useRef<{ start: number; width: number } | null>(null)
  const closeMenu = useCallback(() => showMenu(undefined), [])
  const frame = useWebUI(
    page,
    654,
    !!draft || !!popup || !!confirmation,
    () => selection.clear(),
    (text) => bookmarkURL(view.folder, text),
  )
  const { root, query, narrow, drawer, search } = frame
  const { data, message, setMessage, failure, busy, perform, refresh } = useBookmarks(
    profileId,
    allowed && visible,
    frame.reload,
  )
  const revision = data?.revision ?? -1
  const tree = useMemo(() => indexBookmarks(data?.root), [data])
  const folder = tree.get(view.folder)?.children ? view.folder : '1'
  const rows = useMemo(() => shownBookmarks(tree, folder, query), [tree, folder, query])
  const selection = useBookmarkSelection(rows, page.url, query)
  const { selected, picked, body, cursor } = selection
  const drag = useBookmarkDrag(
    tree,
    revision,
    selected,
    search,
    (items, destination) => void arrange(items, destination),
  )
  const canUndo = message?.undo !== undefined && message.undo === revision
  useLayoutEffect(() => {
    setDraft(undefined)
    setConfirmation(undefined)
    closeMenu()
  }, [page.url])
  useLayoutEffect(() => {
    if (!visible) closeMenu()
  }, [visible])
  useLayoutEffect(() => {
    closeMenu()
    if (clip?.cut && clip.revision !== revision) setClip(undefined)
    if (confirmation && confirmation.revision !== revision) setConfirmation(undefined)
  }, [revision])
  function focus() {
    body.current?.focus({ preventScroll: true })
  }
  function browse(parentId: string, show?: string) {
    frame.collapseSearch()
    selection.reveal.current = show
    openWebUI(page, bookmarkURL(parentId))
    requestAnimationFrame(focus)
  }
  async function submit(edits: BookmarkEdit[], text: string, expected = revision) {
    if (!edits.length) return
    const reply = await perform({ kind: 'edit', edits, revision: expected }, text)
    if (!reply) return
    selection.clear()
    if (reply.changedIds?.length === 1) selection.reveal.current = reply.changedIds[0]
    focus()
    return reply
  }
  async function arrange(items: BookmarkNode[], destination: BookmarkPosition | null) {
    const text = destination ? 'Moved' : items.length > 1 ? 'Items deleted' : 'Deleted'
    const result = await perform(
      { kind: 'arrange', ids: items.map((item) => item.id), destination, revision },
      text,
    )
    if (!result) return
    selection.clear()
    if (result.changedIds?.length === 1) selection.reveal.current = result.changedIds[0]
    focus()
    return result
  }
  function undo() {
    if (!canUndo) return
    void perform({ kind: 'undo', revision }).then(() => {
      selection.clear()
      focus()
    })
  }
  function edit(folder: boolean, parentId: string, item?: BookmarkNode) {
    frame.show(false)
    setDraft({ item, folder, parentId, revision })
  }
  function remove(items: BookmarkNode[], confirmed = false) {
    const unique = distinctBookmarks(tree, items)
    if (!confirmed && unique.some((i) => i.children?.length)) {
      setConfirmation({ rows: unique, revision, remove: true })
      return
    }
    void arrange(unique, null)
  }
  function used(item: BookmarkNode) {
    if (item.url)
      void request('bookmarks', { profileId, op: { kind: 'used', id: item.id, url: item.url } }).catch(
        () => {},
      )
  }
  function open(item: BookmarkNode, background = false) {
    if (!item.url) {
      browse(item.id)
      return
    }
    used(item)
    openURL(item.url, { title: item.title, background, referrerId: current().tab?.id })
  }
  function openAll(items: BookmarkNode[], confirmed = false) {
    const entries = links(distinctBookmarks(tree, items))
    if (entries.length > 15 && !confirmed) {
      setConfirmation({ rows: entries, revision, remove: false })
      return
    }
    if (!entries.length) {
      if (items.length === 1) open(items[0])
      else setMessage({ text: 'No bookmarks to open.' })
      return
    }
    selection.clear()
    if (entries.length > 1000) {
      setMessage({ text: 'Open up to 1,000 bookmarks at once.' })
      return
    }
    entries.forEach(used)
    openVisits(entries.map((row) => ({ title: row.title, url: row.url! })))
  }
  function launch(item: BookmarkNode, mode: 'browser' | 'incognito') {
    if (mode === 'browser') used(item)
    void request('openWindow', { mode, url: item.url, profileId, spaceId: current().space.id }).catch(
      notifyError,
    )
  }

  async function copy(items: BookmarkNode[], cut = false) {
    const unique = distinctBookmarks(tree, items)
    if (!unique.length) return
    const text = unique.map((i) => i.url ?? i.title).join('\n')
    await request('clipboard', { text })
    setClip({ text, cut, ids: new Set(unique.map((n) => n.id)), revision })
    if (!cut) setMessage({ text: unique.length === 1 ? 'Copied' : 'Items copied' })
    focus()
  }
  async function paste(destination: BookmarkPosition) {
    const text = await request('clipboard', {})
    if (clip && text === clip.text) {
      if (clip.revision !== revision) {
        setMessage({ text: 'Bookmarks changed. Copy the items again.' })
        return
      }
      const items = [...clip.ids].map((id) => tree.get(id)!)
      if (clip.cut) {
        if (await arrange(items, destination)) setClip(undefined)
      } else {
        const result = await perform(
          { kind: 'copy', ids: [...clip.ids], revision, destination },
          'Pasted',
        )
        if (result?.snapshot) {
          setClip({ ...clip, revision: result.snapshot.revision })
          selection.clear()
          selection.reveal.current = result.changedIds?.[0]
          focus()
        }
      }
      return
    }
    if (text.length > 1024 * 1024) {
      setMessage({ text: 'Clipboard contents are too large.' })
      return
    }
    const addresses = text
      .trim()
      .split(/\r?\n/)
      .map((s) => webURL(s.trim()))
    if (addresses.some((a) => !a)) {
      setMessage({ text: 'Copy a bookmark or a web address to paste it here.' })
      return
    }
    await submit(
      addresses.map((url, i) => ({
        kind: 'create',
        entry: {
          title: url!.hostname,
          url: url!.href,
          parentId: destination.parentId,
          index: destination.index === undefined ? undefined : destination.index + i,
        },
      })),
      'Pasted',
    )
  }

  function insertAt(items: BookmarkNode[]): BookmarkPosition {
    const last = items.at(-1)
    if (!last || search) return { parentId: folder }
    return { parentId: last.parentId, index: last.index! + 1 }
  }
  function show(e: MouseEvent, title: string, actions: BookmarkMenuEntry[]) {
    e.preventDefault()
    e.stopPropagation()
    const focus = e.currentTarget as HTMLElement
    const bounds = focus.getBoundingClientRect()
    const point =
      e.type === 'contextmenu' && (e.clientX || e.clientY)
        ? { x: e.clientX, y: e.clientY }
        : { x: bounds.right - 20, y: bounds.bottom }
    showMenu({ title, point, actions, focus })
  }
  function general(e: MouseEvent, parentId = folder) {
    const sort = tree.get(parentId)?.children?.length ?? 0
    show(e, 'Bookmarks', [
      {
        label: 'Sort by name',
        disabled: sort < 2 || search,
        run: () => void perform({ kind: 'sort', parentId, revision }, 'Sorted'),
      },
      { label: 'Undo', disabled: !canUndo, run: undo, hint: '⌘Z' },
      {
        label: 'Paste',
        disabled: search,
        hint: '⌘V',
        run: () => void paste({ parentId }).catch(notifyError),
      },
      null,
      { label: 'Add new bookmark', disabled: search, run: () => edit(false, parentId) },
      { label: 'Add new folder', disabled: search, run: () => edit(true, parentId) },
      null,
      { label: 'Import bookmarks', run: () => void perform({ kind: 'import', revision }) },
      { label: 'Export bookmarks', run: () => void perform({ kind: 'export' }, 'Bookmarks exported') },
    ])
  }
  function menu(e: MouseEvent, item: BookmarkNode, inTree = false) {
    const group = !inTree && picked.has(item.id)
    const items = group ? selected : [item]
    if (!inTree && !group) selection.pick(rows.indexOf(item))
    const actions: BookmarkMenuEntry[] = []
    const single = items.length === 1
    if (!item.folderType) {
      if (single)
        actions.push({
          label: item.url ? 'Edit' : 'Rename',
          run: () => edit(!item.url, item.parentId!, item),
        })
      actions.push(
        { label: 'Delete', run: () => remove(items) },
        null,
        { label: 'Cut', run: () => void copy(items, true).catch(notifyError), hint: '⌘X' },
        { label: 'Copy', run: () => void copy(items).catch(notifyError), hint: '⌘C' },
      )
    }
    const destination = inTree ? { parentId: item.id } : insertAt(items)
    if (!search || inTree)
      actions.push({ label: 'Paste', hint: '⌘V', run: () => void paste(destination).catch(notifyError) })
    if (item.children && single) {
      actions.push(
        null,
        { label: 'Add new bookmark', run: () => edit(false, item.id) },
        { label: 'Add new folder', run: () => edit(true, item.id) },
      )
      if (!inTree) actions.push({ label: 'Open folder', run: () => browse(item.id) })
    }
    if (search && !inTree && single)
      actions.push({ label: 'Show in folder', run: () => browse(item.parentId!, item.id) })
    actions.push(null)
    if (single && item.url) {
      actions.push(
        { label: 'Open in new tab', run: () => open(item) },
        { label: 'Open in new window', run: () => launch(item, 'browser') },
        { label: 'Open in Incognito window', run: () => launch(item, 'incognito') },
      )
    } else {
      const count = links(distinctBookmarks(tree, items)).length
      actions.push({ label: 'Open all (' + count + ')', disabled: !count, run: () => openAll(items) })
    }
    show(e, 'Bookmark actions', actions)
  }
  function key(e: KeyboardEvent) {
    if (
      e.nativeEvent.isComposing ||
      e.defaultPrevented ||
      !data ||
      popup ||
      draft ||
      confirmation ||
      busy
    )
      return
    if (e.target instanceof HTMLInputElement) return
    const modifier = e.metaKey || e.ctrlKey
    const name = e.key.toLowerCase()
    if (e.key === 'Escape') {
      e.preventDefault()
      if (drawer) frame.show(false)
      else if (clip?.cut) setClip(undefined)
      else if (selected.length) selection.clear()
      else frame.reset()
      return
    }
    if (modifier && name === 'z' && canUndo && !e.shiftKey) {
      e.preventDefault()
      undo()
      return
    }
    if (selection.key(e) || e.target !== body.current) return
    const item = selected.length === 1 ? selected[0] : rows[cursor]
    if (modifier && ['x', 'c'].includes(name) && selected.length)
      void copy(selected, name === 'x').catch(notifyError)
    else if (modifier && name === 'v' && !search) void paste(insertAt(selected)).catch(notifyError)
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length) remove(selected)
    else if (e.key === 'F2' && item && selected.length <= 1) edit(!item.url, item.parentId!, item)
    else if (e.key === 'Enter' && selected.length > 1) openAll(selected)
    else if (e.key === 'Enter' && item) open(item, modifier)
    else if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && item) {
      const option = document.getElementById(prefix + item.id)
      option?.querySelector('button')?.click()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const navigation = (
    <BookmarkFolders tree={tree} active={folder} open={browse} menu={menu} drag={drag} search={search} />
  )
  const promptTitle = confirmation
    ? confirmation.remove
      ? 'Delete selected bookmarks?'
      : 'Open ' + confirmation.rows.length + ' tabs?'
    : ''
  return (
    <SettingsSurface.Provider value={root}>
      <div
        className="web-settings web-bookmarks"
        ref={root}
        data-dark={frame.dark}
        data-compact={narrow}
        tabIndex={-1}
        onKeyDown={key}
        style={{ '--bm-width': width + 'px' } as React.CSSProperties}
      >
        <HistoryShield />
        <div className="wh-area" inert={drawer}>
          {selected.length > 1 ? (
            <SelectedHeader
              count={selected.length}
              clear={selection.clear}
              open={() => openAll(selected)}
              remove={() => remove(selected)}
            />
          ) : (
            <WebHeader title="Bookmarks" frame={frame} raised={raised}>
              <button
                className="ws-round"
                aria-haspopup="menu"
                disabled={!data || busy}
                aria-label="More actions"
                aria-expanded={popup?.title === 'Bookmarks'}
                onClick={(e) => general(e)}
              >
                <EllipsisVertical size={19} />
              </button>
            </WebHeader>
          )}
          <div className="ws-body">
            {!narrow && (
              <>
                {navigation}
                <div
                  className="bm-resizer"
                  role="separator"
                  aria-label="Folder sidebar width"
                  aria-orientation="vertical"
                  aria-valuenow={width}
                  aria-valuemin={256}
                  aria-valuemax={Math.max(256, (root.current?.clientWidth ?? 640) * 0.4)}
                  tabIndex={0}
                  onDoubleClick={() => resize(256)}
                  onPointerDown={(e) => {
                    if (e.button) return
                    e.currentTarget.setPointerCapture(e.pointerId)
                    split.current = {
                      start: e.clientX,
                      width: e.currentTarget.previousElementSibling!.getBoundingClientRect().width,
                    }
                  }}
                  onPointerMove={(e) => {
                    if (!split.current) return
                    resize(
                      Math.round(
                        Math.min(
                          root.current!.clientWidth * 0.4,
                          Math.max(256, split.current.width + e.clientX - split.current.start),
                        ),
                      ),
                    )
                  }}
                  onLostPointerCapture={() => (split.current = null)}
                  onKeyDown={(e) => {
                    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
                    e.preventDefault()
                    resize(
                      Math.min(
                        root.current!.clientWidth * 0.4,
                        Math.max(256, width + (e.key === 'ArrowRight' ? 16 : -16)),
                      ),
                    )
                  }}
                />
              </>
            )}
            <main
              ref={body}
              className="bm-main"
              role="listbox"
              aria-label="Bookmark list"
              aria-multiselectable="true"
              tabIndex={0}
              aria-activedescendant={rows[cursor] ? prefix + rows[cursor].id : undefined}
              aria-busy={busy || (allowed && !data && !failure)}
              onScroll={(e) => {
                closeMenu()
                raise(e.currentTarget.scrollTop > 0)
              }}
              onClick={(e) => {
                if (!(e.target as Element).closest('.bm-row')) selection.clear()
              }}
              onContextMenu={(e) => {
                if (data) general(e)
              }}
              onDragOver={(e) => {
                const dest = tree.get(folder)
                if (dest && !search) drag.over(e, dest, true)
              }}
              onDrop={(e) => {
                const dest = tree.get(folder)
                if (dest && !search) drag.drop(e, dest, true)
              }}
            >
              {rows.length ? (
                <BookmarkList
                  profileId={profileId}
                  revision={revision}
                  view={body}
                  rows={rows}
                  cursor={cursor}
                  prefix={prefix}
                  selected={picked}
                  drag={drag}
                  menu={menu}
                  choose={selection.choose}
                  open={open}
                  cut={clip?.cut ? clip.ids : undefined}
                />
              ) : (
                <div className="bm-empty" role="status">
                  {!allowed ? (
                    'Open a regular window to view bookmarks.'
                  ) : failure ? (
                    <>
                      {failure}
                      <button className="ws-button" onClick={() => void refresh()}>
                        Try again
                      </button>
                    </>
                  ) : !data ? (
                    'Loading bookmarks…'
                  ) : search ? (
                    'No search results'
                  ) : (
                    'This folder is empty'
                  )}
                </div>
              )}
            </main>
          </div>
        </div>
        <WebDrawer frame={frame} title="Bookmarks">
          {navigation}
        </WebDrawer>
        {message && (
          <div className="bm-toast" role="status">
            {message.text}
            {canUndo && <button onClick={undo}>Undo</button>}
          </div>
        )}
        {popup && <BookmarkMenu popup={popup} close={closeMenu} />}
        {draft && (
          <BookmarkEditor
            draft={draft}
            close={() => {
              setDraft(undefined)
              focus()
            }}
            save={(change) => {
              setDraft(undefined)
              void submit(
                [change],
                change.kind === 'create' ? (draft.folder ? 'Folder added' : 'Bookmark added') : 'Saved',
                draft.revision,
              )
            }}
          />
        )}
        {confirmation && (
          <SettingsDialog
            className="bm-dialog"
            title={promptTitle}
            close={() => setConfirmation(undefined)}
          >
            <div className="ws-editor">
              <h3>{promptTitle}</h3>
              <p>
                {confirmation.remove
                  ? 'This will delete the selected folders and all the bookmarks inside them.'
                  : 'Opening many tabs at once can slow down your browser.'}
              </p>
              <div className="ws-actions">
                <button className="ws-button" onClick={() => setConfirmation(undefined)}>
                  Cancel
                </button>
                <button
                  className="ws-button main"
                  onClick={() => {
                    setConfirmation(undefined)
                    if (confirmation.remove) remove(confirmation.rows, true)
                    else openAll(confirmation.rows, true)
                  }}
                >
                  {confirmation.remove ? 'Delete' : 'Open all'}
                </button>
              </div>
            </div>
          </SettingsDialog>
        )}
      </div>
    </SettingsSurface.Provider>
  )
}
