import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AppWindow, Cast, FileAudio, FileVideo, Monitor, PanelTop, ScreenShare } from 'lucide-react'
import type { ScreenQuestion, ShareSource, SurfaceKind } from '../../shared/display'
import { webURL } from '../../shared/urls'
import { Modal } from '../common/Controls'
import { Favicon } from '../common/Icons'
import { dismiss, request, useUI, pageById } from '../store'
import './presentation.css'

const kinds = [
  { id: 'tab', label: 'Arc Tab', Icon: PanelTop },
  { id: 'window', label: 'Window', Icon: AppWindow },
  { id: 'screen', label: 'Entire Screen', Icon: Monitor },
] as const

function keepFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab') return
  const buttons = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled)',
  )
  const first = buttons[0]
  const last = buttons[buttons.length - 1]
  if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
    event.preventDefault()
    ;(event.shiftKey ? last : first)?.focus()
  }
}

function TabIcon({ item }: { item: ShareSource }) {
  const page = useUI((s) => (item.pageId ? pageById(s, item.pageId) : undefined))
  if (item.media) {
    const Icon = item.media === 'video' ? FileVideo : FileAudio
    return <Icon size={16} aria-hidden />
  }
  return <Favicon url={page?.url ?? 'https://' + item.host} favicon={page?.favicon} />
}
export function ScreenPicker({ question: q }: { question: ScreenQuestion }) {
  const [kind, setKind] = useState<SurfaceKind>('tab')
  const [items, setItems] = useState<ShareSource[] | undefined>(q.tabs)
  const [chosen, select] = useState('')
  const [audio, setAudio] = useState(false)
  const decided = useRef(false)
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
      if (!decided.current) void request('chooseDisplay', { id: q.id })
    },
    [q.id],
  )
  function choose(kind: SurfaceKind) {
    const version = ++generation.current
    setKind(kind)
    select('')
    setAudio(false)
    if (kind === 'tab') return setItems(q.tabs)
    setItems(undefined)
    void request('shareSources', { id: q.id, type: kind })
      .catch(() => [])
      .then((options) => {
        if (version === generation.current) setItems(options)
      })
  }
  function commit() {
    if (decided.current || !chosen) return
    decided.current = true
    void request('chooseDisplay', {
      id: q.id,
      source: chosen,
      audio: kind === 'tab' && q.audio && audio,
    })
    dismiss()
  }
  const host = webURL(q.origin)?.host
  const Icon = kinds.find((k) => k.id === kind)!.Icon
  return (
    <Modal label="Choose what to share" className="screen-picker">
      <div onKeyDown={keepFocus}>
        <h2>
          Choose what to share with <bdi dir="ltr">{host}</bdi>
        </h2>
        <div role="group" aria-label="Source type" className="source-kinds">
          {kinds
            .filter((k) => k.id !== 'screen' || q.screens)
            .map((k) => (
              <button key={k.id} aria-pressed={kind === k.id} onClick={() => choose(k.id)}>
                {k.label}
              </button>
            ))}
        </div>
        <div className={'source-list ' + kind} role="group" aria-label="Available sources">
          {items?.length ? (
            items.map((item) => (
              <button key={item.id} aria-pressed={chosen === item.id} onClick={() => select(item.id)}>
                {item.image ? (
                  <img src={item.image} alt="" />
                ) : kind === 'tab' ? (
                  <TabIcon item={item} />
                ) : (
                  <Icon size={40} aria-hidden />
                )}
                <bdi className="truncate">{item.name}</bdi>
                {item.current && <em>This tab</em>}
                {(item.host || item.media) && (
                  <small className="truncate" dir="ltr">
                    {item.media ? 'Local ' + item.media : item.host}
                  </small>
                )}
              </button>
            ))
          ) : (
            <div role="status">
              {!items
                ? 'Looking for sources…'
                : kind === 'tab'
                  ? 'No tabs are available.'
                  : 'No sources found. Check your screen recording permissions and try again.'}
            </div>
          )}
        </div>
        <div className="actions">
          {kind === 'tab' && q.audio && (
            <label>
              <input
                type="checkbox"
                checked={audio}
                onChange={(e) => setAudio(e.currentTarget.checked)}
              />{' '}
              Also share tab audio
            </label>
          )}
          <button className="secondary" autoFocus onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" disabled={!chosen} onClick={commit}>
            Share
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function SharingStatus() {
  const list = useUI((s) => s.sharing)
  if (!list.length) return null
  return (
    <aside className="sharing-status" aria-label="Screen sharing">
      {list.map((s) =>
        s.casting ? (
          <div key={s.id} className="live-share">
            <Cast size={16} aria-hidden />
            <span className="truncate" title={s.name}>
              {s.casting.connecting
                ? 'Connecting to '
                : s.casting.site
                  ? 'Casting ' + s.casting.site + ' to '
                  : s.kind === 'tab'
                    ? 'Casting tab to '
                    : 'Casting screen to '}
              <bdi>{s.casting.device}</bdi>
            </span>
            <button onClick={() => void request('stopDisplay', s.id)}>
              {s.casting.connecting ? 'Cancel' : 'Stop casting'}
            </button>
          </div>
        ) : (
          <div key={s.id} className="live-share">
            <ScreenShare size={16} aria-hidden />
            <span className="truncate" title={s.name}>
              <bdi dir="ltr">{webURL(s.origin)?.host}</bdi> is sharing{' '}
              {s.kind === 'tab' ? 'a tab' : s.kind === 'window' ? 'a window' : 'your screen'}
            </span>
            <button onClick={() => void request('stopDisplay', s.id)}>Stop Sharing</button>
          </div>
        ),
      )}
    </aside>
  )
}
