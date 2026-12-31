import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { BookMarked, Check, ChevronDown, ChevronUp, CircleCheck, CirclePlus, X } from 'lucide-react'
import { articleAge, type ArticleRow, type ReadingSnapshot } from '../../shared/readingList'
import { panelTop } from '../../shared/extensionPanel'
import { current, get, isMac, notifyError, request } from '../store'
import { closeArticles, savableArticle, saveArticle } from './articles'
import { SidePanel } from './ExtensionPanel'
import { focusContent, openURL } from './navigation'
import {
  firstTop,
  headingStep,
  rowHeight,
  useArticlePage,
  useReadingList,
  visiblePages,
} from './useReadingList'
import './readingList.css'

type PanelProps = { profileId: string; dark: boolean }
type Edit = ReturnType<typeof useReadingList>['edit']
type Cursor = { read: boolean; index: number; control: number; origin: Element | null }
type ArticleProps = {
  profileId: string
  snapshot: ReadingSnapshot
  read: boolean
  offset: number
  from: number
  to: number
  now: number
  edit: Edit
  refresh: () => void
  onKey: (e: KeyboardEvent, index: number) => void
  seek?: Cursor
  arrived: () => void
}
type Destination = 'here' | 'foreground' | 'background' | 'browser' | 'incognito' | 'split'
function destination(e: MouseEvent): Destination | undefined {
  // The Chromium side panel asks the browser to navigate. Its Alt-only
  // save disposition produces no navigation in the browser navigator.
  const primary = isMac() ? e.metaKey : e.ctrlKey
  if (primary && e.altKey && !e.shiftKey) return 'split'
  if (e.button === 1 || primary) return e.shiftKey ? 'foreground' : 'background'
  if (e.shiftKey) return 'browser'
  return e.altKey ? undefined : 'here'
}

function Articles({
  profileId,
  snapshot,
  offset,
  read,
  from,
  to,
  now,
  edit,
  refresh,
  onKey,
  seek,
  arrived,
}: ArticleProps) {
  const { rows, failed, retry } = useArticlePage(profileId, snapshot, { read, offset }, refresh)
  const target = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!seek || !target.current) return
    // A paged request can finish after the user has left the list.
    const active = document.activeElement
    if ((active === document.body || active === seek.origin) && !get().panel && !get().sheet) {
      target.current.querySelectorAll('button')[seek.control]?.focus({ preventScroll: true })
    }
    arrived()
  }, [rows, from, to, seek, arrived])
  const revision = snapshot.revision
  const label = read ? 'Mark as unread' : 'Mark as read'
  function owns() {
    return get().readingProfile === profileId && current().profile.id === profileId
  }
  function launch(row: ArticleRow, where?: Destination) {
    if (!where || !owns()) return
    if (where === 'browser' || where === 'incognito') {
      void request('openWindow', {
        mode: where,
        spaceId: current().space.id,
        url: row.url,
        profileId,
      }).catch(notifyError)
      return
    }
    openURL(row.url, {
      title: row.title,
      axis: where === 'split' ? 'horizontal' : undefined,
      background: where === 'background',
      replace: where === 'here',
      transition: 'auto_bookmark',
    })
  }
  function change(url: string) {
    void edit({ kind: 'set', url, hasBeenRead: !read, revision })
  }
  function remove(url: string) {
    void edit({ kind: 'remove', url, revision })
  }
  async function context(row: ArticleRow) {
    const action = await request('menu', {
      items: [
        { id: 'background', label: 'Open in New Tab' },
        { id: 'browser', label: 'Open in New Window' },
        { id: 'incognito', label: 'Open in Incognito Window' },
        {},
        { id: 'status', label: read ? 'Mark as Unread' : 'Mark as Read' },
        { id: 'remove', label: 'Delete' },
      ],
    })
    if (!owns()) return
    if (action === 'status') change(row.url)
    if (action === 'remove') remove(row.url)
    if (action === 'background' || action === 'browser' || action === 'incognito') launch(row, action)
  }
  if (failed)
    return (
      <button style={{ position: 'absolute', top: (offset + from) * rowHeight }} onClick={retry}>
        Try again
      </button>
    )
  return rows?.slice(from, to).map((article, position) => {
    const { url, title, icon, lastUpdateTime } = article
    const site = new URL(url).host.replace(/^www\./i, '')
    const index = offset + from + position
    const age = articleAge(now, lastUpdateTime)
    return (
      <div
        key={url}
        role="listitem"
        ref={seek?.index === index ? target : undefined}
        aria-label={[title || url, site, age].filter(Boolean).join(' - ')}
        aria-posinset={index + 1}
        aria-setsize={read ? snapshot.read : snapshot.unread}
        data-article={index}
        data-arriving={seek?.index === index && seek.control ? true : undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          void context(article).catch(notifyError)
        }}
        onKeyDown={(e) => onKey(e, index)}
        className="reading-row"
        style={{ top: index * rowHeight, height: rowHeight }}
      >
        <button
          className="reading-open"
          title={url}
          onClick={(e) => launch(article, destination(e))}
          onMouseDown={(e) => {
            if (e.button === 1) e.preventDefault()
          }}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              launch(article, destination(e))
            }
          }}
        >
          <span className="reading-picture" aria-hidden>
            {icon ? (
              <img src={icon} width={16} height={16} alt="" draggable={false} />
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M8 1C4.07 1 1 4.07 1 8S4.07 15 8 15 15 11.93 15 8 11.93 1 8 1ZM2.7 8a5.3 5.3 0 0 1 6.08-5.24q.16.87-.32 1.36A2 2 0 0 0 6.7 6.1v.57h2.08c.64 0 .58 2 2.62 2 .79 0 1.45-.34 1.89-1.09a5.3 5.3 0 0 1-6.96 5.45v-1.61H8.6A3 3 0 0 0 5.63 8Z"
                />
              </svg>
            )}
          </span>
          <span className="reading-meta">
            <bdi dir="auto">{title || url}</bdi>
            <span aria-hidden>
              <bdi dir="ltr">{site}</bdi>
              {age ? ' · ' + age : ''}
            </span>
          </span>
        </button>
        <span className="reading-actions">
          <button title={label} aria-label={label} onClick={() => change(url)}>
            <CircleCheck
              size={16}
              strokeWidth={2}
              fill={read ? 'var(--reading-dim)' : 'none'}
              color={read ? 'var(--reading-active)' : 'currentColor'}
            />
          </button>
          <button title="Delete" aria-label="Delete" onClick={() => remove(url)}>
            <X size={14} />
          </button>
        </span>
      </div>
    )
  })
}

function EmptyShelf() {
  return (
    <div className="reading-empty">
      <svg viewBox="0 0 176 112" width="176" height="112" aria-hidden="true">
        <g transform="translate(23 13) rotate(15)">
          <rect width="15" height="95" rx="1" fill="#34a853" />
        </g>
        <rect x="38" y="3" width="16" height="105" rx="1" fill="var(--reading-paper)" />
        <path d="M39 4V107M54 4V107" stroke="#4285f4" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M43 3V108M49 3V108" stroke="#bcc8dd" strokeWidth="2" />
        <rect x="57" y="13" width="16" height="95" rx="1" fill="#4285f4" />
        <rect
          x="62"
          y="87"
          width="5"
          height="14"
          rx="2.5"
          stroke="#276adb"
          fill="none"
          strokeWidth="2"
        />
        <rect x="80" y="49" width="77" height="14" fill="var(--reading-paper)" />
        <path d="M80 48H157M80 62H157" stroke="#34a853" strokeWidth="2" />
        <path d="M80 53H157M80 57H157" stroke="#cdd7dc" strokeWidth="2" />
        <rect x="77" y="68" width="93" height="14" stroke="#fbbc04" strokeWidth="2" fill="none" />
        <rect x="92" y="86" width="75" height="22" rx="1.5" fill="#cdd7dc" />
        <rect x="147" y="94" width="14" height="6" rx="3" fill="var(--reading-bg)" />
      </svg>
      <h2>You'll find your reading list here</h2>
      <p>To add a page to read later, click the button</p>
    </div>
  )
}

export function ReadingPanel({ profileId, dark }: PanelProps) {
  const page = savableArticle()
  const [unreadOpen, toggleUnread] = useState(true)
  const [readOpen, toggleRead] = useState(false)
  const [seek, go] = useState<Cursor>()
  const [viewport, resize] = useState({ y: 0, height: 640 })
  const [now, time] = useState(Date.now)
  const list = useRef<HTMLDivElement>(null)

  // Rows belong to a revision, so an old pointer press cannot act on a
  // replacement. Before updating, remember the focused control by position.
  // Never move focus to a destructive control in a different section.
  const { snapshot, error, edit, refresh } = useReadingList(profileId, page?.url, (next) => {
    const origin = document.activeElement
    const row = origin?.closest<HTMLElement>('[data-article]')
    if (!row || !list.current?.contains(row) || !(origin instanceof HTMLButtonElement)) return
    const read = row.parentElement?.dataset.read === 'true'
    const count = read ? next.read : next.unread
    const index = Number(row.dataset.article)
    if (!count) {
      go(undefined)
      list.current.focus({ preventScroll: true })
      return
    }
    go({
      read,
      index: Math.min(index, count - 1),
      control: index < count ? [...row.querySelectorAll('button')].indexOf(origin) : 0,
      origin,
    })
  })

  useLayoutEffect(() => {
    const node = list.current!
    const size = new ResizeObserver(() => resize({ y: node.scrollTop, height: node.clientHeight }))
    size.observe(node)
    return () => size.disconnect()
  }, [])
  useEffect(() => {
    const tick = setInterval(() => time(Date.now()), 30000)
    return () => clearInterval(tick)
  }, [])
  useLayoutEffect(() => {
    time(Date.now())
  }, [snapshot?.revision])
  const unread = snapshot?.unread ?? 0
  const read = snapshot?.read ?? 0
  const firstCount = unreadOpen ? unread : 0
  const secondCount = readOpen ? read : 0
  const total = firstCount + secondCount
  const top = (second: boolean) =>
    firstTop + (second && unread ? headingStep + firstCount * rowHeight : 0)

  function seekRow(absolute: number) {
    if (!total) return
    const next = (absolute + total) % total
    const second = next >= firstCount
    const at = second ? next - firstCount : next
    const y = top(second) + at * rowHeight
    const node = list.current!
    if (y < node.scrollTop) node.scrollTop = y
    else if (y + rowHeight > node.scrollTop + node.clientHeight)
      node.scrollTop = y + rowHeight - node.clientHeight
    resize({ y: node.scrollTop, height: node.clientHeight })
    go({ read: second, index: at, control: 0, origin: document.activeElement })
  }

  function navigate(e: KeyboardEvent, second: boolean, index: number) {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      return
    }
    if (e.nativeEvent.isComposing || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return
    const absolute = index + (second ? firstCount : 0)
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const buttons = [...e.currentTarget.querySelectorAll('button')]
      const now = buttons.findIndex((b) => b === document.activeElement)
      buttons[(now + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    } else if (e.key === 'ArrowDown') seekRow(absolute + 1)
    else if (e.key === 'ArrowUp') seekRow(absolute - 1)
    else if (e.key === 'Home') seekRow(0)
    else if (e.key === 'End') seekRow(total - 1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  function section(second: boolean) {
    const count = second ? read : unread
    if (!count || !snapshot) return null
    const title = second ? "Pages you've read" : 'Unread'
    const open = second ? readOpen : unreadOpen
    const toggle = second ? toggleRead : toggleUnread
    const label = (open ? 'Collapse ' : 'Expand ') + title
    return (
      <section className="reading-group">
        <div className="reading-group-heading">
          <h2>{title}</h2>
          <button title={label} aria-label={label} aria-expanded={open} onClick={() => toggle(!open)}>
            {open ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
          </button>
        </div>
        {open && (
          <div
            role="list"
            data-read={second}
            aria-label={title}
            className="reading-items"
            style={{ height: count * rowHeight }}
          >
            {visiblePages(top(second), count, viewport).map((page) => (
              <Articles
                key={snapshot.revision + ':' + page.offset}
                profileId={profileId}
                snapshot={snapshot}
                read={second}
                {...page}
                now={now}
                edit={edit}
                refresh={refresh}
                seek={seek?.read === second ? seek : undefined}
                arrived={() => go(undefined)}
                onKey={(e, index) => navigate(e, second, index)}
              />
            ))}
          </div>
        )}
      </section>
    )
  }
  const empty = !unread && !read
  const mark = !!page && snapshot?.url === page.url && snapshot.current === 'unread'
  function action() {
    if (mark) void edit({ kind: 'set', url: page.url, hasBeenRead: true, revision: snapshot.revision })
    else void saveArticle(true)
  }
  function close() {
    closeArticles()
    focusContent()
  }
  return (
    <SidePanel
      profileId={profileId}
      name="Reading List"
      icon={<BookMarked size={16} />}
      close={close}
      focus={() => {
        if (total) seekRow(0)
        else list.current?.focus()
      }}
    >
      <div
        className="reading-panel"
        data-dark={dark}
        style={{ top: panelTop }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !get().panel && !get().sheet) {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      >
        <div
          ref={list}
          className="reading-scroll"
          tabIndex={-1}
          onScroll={(e) =>
            resize({ y: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })
          }
        >
          {error ? (
            <div className="reading-empty" role="alert">
              <p>Couldn’t load the Reading List.</p>
              <button onClick={refresh}>Try again</button>
            </div>
          ) : (
            snapshot &&
            (empty ? (
              <EmptyShelf />
            ) : (
              <div className="reading-card">
                {section(false)}
                {section(true)}
              </div>
            ))
          )}
        </div>
        <div
          role="toolbar"
          aria-label="Reading List"
          className={'reading-bottom' + (empty ? ' empty' : '')}
        >
          <button onClick={action} disabled={error || !page || !snapshot || page.url !== snapshot.url}>
            {mark ? <Check size={20} /> : <CirclePlus size={20} />}
            <span>{mark ? 'Mark current tab as read' : 'Add current tab'}</span>
          </button>
        </div>
      </div>
    </SidePanel>
  )
}
