import { sitePermission } from '../../shared/permissions'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Globe2, Play, RotateCw, X } from 'lucide-react'
import type { EaselObject } from '../../shared/types'
import { previewTarget, type PreviewBox } from '../../shared/easelEmbed'
import { current, get, notifyError, request, subscribe } from '../store'
import { openURL } from '../browser/navigation'
import { screenFrame } from './EaselControls'
import './easelPreview.css'

type Camera = Parameters<typeof screenFrame>[1]

export function EmbedButtons({
  objects,
  view,
  show,
}: {
  objects: EaselObject[]
  view: Camera
  show: (item: EaselObject) => void
}) {
  return objects.map((item, index) => {
    if (!item.embed) return null
    const box = screenFrame(item, view)
    const x = box.x + box.width / 2
    const y = box.y + (box.height - Math.min(59 * view.scale, box.height * 0.42)) / 2
    if (x < 0 || y < 0 || x > view.width || y > view.height || box.width < 54 || box.height < 76)
      return null
    const target = previewTarget(item)
    if (!target) return null
    // A card at the back may be partially covered by another object.
    // The topmost canvas item keeps its normal pointer behavior.
    for (let i = index + 1; i < objects.length; i++) {
      const rect = screenFrame(objects[i], view)
      if (
        rect.x <= x + 20 &&
        rect.y <= y + 20 &&
        rect.x + rect.width >= x - 20 &&
        rect.y + rect.height >= y - 20
      )
        return null
    }
    const video = item.embed.type === 'video'
    const title = (video ? 'Play Video' : 'Browse in Easel') + ' · ' + new URL(target).host
    return (
      <button
        key={item.id}
        className={'embed-button' + (video ? ' video' : '')}
        title={title}
        aria-label={title}
        style={{ left: x, top: y }}
        onClick={() => show(item)}
      >
        {video ? (
          <Play size={22} fill="currentColor" />
        ) : (
          <>
            <Globe2 size={16} />
            {box.width > 176 ? 'Browse in Easel' : null}
          </>
        )}
      </button>
    )
  })
}

type Selection = { doc: string; item: string; target: string }
export type OpenCard = Selection

function bindSurface(node: HTMLElement, selection: Selection, token: string, leave: () => void) {
  const frame = node.closest('.page-frame')!
  let pending = 0,
    last = '',
    disposed = false
  function place() {
    if (disposed) return
    const state = get()
    if (current(state).page?.url !== 'arc://easel/' + selection.doc) {
      leave()
      return
    }
    const rect = node.getBoundingClientRect()
    const { x, y, width, height } = rect
    const moving = [frame, frame.parentElement].some((el) =>
      el?.getAnimations().some((a) => a.playState === 'running'),
    )
    if (moving) queue()
    const visible =
      !moving &&
      frame.classList.contains('visible') &&
      !state.panel &&
      !state.sheet &&
      !state.library &&
      !state.drag &&
      !state.edge &&
      !state.permissions.length &&
      !state.mediaFullscreen &&
      width >= 32 &&
      height >= 32 &&
      !document.querySelector(
        '.tip,.site-departure,dialog[open],.peek-picture,.library-sliding,.space-sliding,.resizing,.resizing-sidebar',
      ) &&
      [
        [x + 6, y + 6],
        [rect.right - 6, y + 6],
        [x + 6, rect.bottom - 6],
        [rect.right - 6, rect.bottom - 6],
        [x + width / 2, y + height / 2],
      ].every(([a, b]) => {
        const el = document.elementFromPoint(a, b)
        return el === node || node.contains(el)
      })
    const box: PreviewBox | undefined = visible ? { x, y, width, height } : undefined
    const doc = state.data.docs[selection.doc]
    const profile = doc?.type === 'easel' && state.data.profiles.find((p) => p.id === doc.profileId)
    const site = profile ? profile.sites[new URL(selection.target).origin] : undefined
    const key = box
      ? JSON.stringify([
          box,
          site?.muted,
          profile && sitePermission(profile, new URL(selection.target).origin, 'sound'),
        ])
      : 'hidden'
    if (key === last) return
    last = key
    void request('easelPreview', { op: 'place', token, box }).catch(notifyError)
  }
  function queue() {
    if (!disposed && !pending)
      pending = requestAnimationFrame(() => {
        pending = 0
        place()
      })
  }
  const resize = new ResizeObserver(queue)
  resize.observe(node)
  const watch = new MutationObserver(queue)
  watch.observe(frame, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['class', 'style'],
  })
  watch.observe(document.querySelector('.app')!, {
    attributes: true,
    childList: true,
    attributeFilter: ['class', 'style', 'data-finished-swipe'],
  })
  const stop = subscribe(queue)
  window.addEventListener('resize', queue)
  place()
  return () => {
    disposed = true
    stop()
    window.removeEventListener('resize', queue)
    resize.disconnect()
    watch.disconnect()
    cancelAnimationFrame(pending)
  }
}

export function EaselPreview({
  card,
  item,
  view,
  leave,
}: {
  card: Selection
  item: EaselObject
  view: Camera
  leave: () => void
}) {
  const mount = useRef<HTMLDivElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [token, setToken] = useState<string>()
  const latest = useRef(leave)
  latest.current = leave
  const [attempt, retry] = useState(0)
  useLayoutEffect(() => {
    let ended = false,
      key: string | undefined,
      unbind: (() => void) | undefined
    const el = mount.current!
    const close = (token: string) => void request('easelPreview', { op: 'close', token }).catch(() => {})
    const release = window.arc.on('previewState', (message) => {
      if (ended || message.token !== key) return
      if (message.state === 'closed') latest.current()
      else setStatus(message.state)
    })
    setStatus('loading')
    done.current?.focus({ preventScroll: true })
    void request('easelPreview', { op: 'open', ...card })
      .then((id) => {
        if (ended) {
          if (id) close(id)
          return
        }
        if (!id) {
          setStatus('failed')
          return
        }
        key = id
        setToken(id)
        unbind = bindSurface(el, card, id, () => latest.current())
      })
      .catch(() => {
        if (!ended) setStatus('failed')
      })
    return () => {
      ended = true
      release()
      unbind?.()
      if (key) close(key)
    }
  }, [card, attempt])
  const box = screenFrame(item, view)
  const size = item.embed?.type === 'video' && item.embed.size
  const video = item.embed?.type === 'video'
  const aspect = video ? Math.max(0.5, Math.min(3, size ? size.width / size.height : 16 / 9)) : 0
  const available = Math.max(32, view.height - 66)
  const width = Math.max(
    32,
    Math.min(view.width - 24, Math.max(400, box.width), video ? available * aspect : Infinity),
  )
  const height = Math.min(available, video ? width / aspect : Math.max(245, box.height - 38)) + 38
  const left = Math.round(
    Math.max(12, Math.min(view.width - width - 12, box.x + (box.width - width) / 2)),
  )
  const top = Math.round(
    Math.max(12, Math.min(view.height - height - 12, box.y + (box.height - height) / 2)),
  )
  const address = item.source?.url ?? item.href
  const url = new URL(card.target)
  function reload() {
    if (status === 'failed') {
      retry((n) => n + 1)
      return
    }
    if (!token || status === 'loading') return
    setStatus('loading')
    void request('easelPreview', { op: 'reload', token }).catch(notifyError)
  }
  return (
    <div
      className="easel-preview"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          leave()
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.preventDefault()
          leave()
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <section
        role="dialog"
        aria-label={video ? 'Video' : 'Website'}
        style={{ top, left, width, height }}
      >
        <header>
          <button title="Reload" aria-label="Reload" onClick={reload} disabled={status === 'loading'}>
            <RotateCw size={15} />
          </button>
          <strong className="truncate" title={url.href}>
            {url.protocol === 'http:' ? 'Not Secure · ' : ''}
            {url.host}
          </strong>
          <button
            onClick={() => {
              if (address) {
                leave()
                openURL(address)
              }
            }}
            title="Open Link in New Tab"
            aria-label="Open Link in New Tab"
          >
            <ArrowUpRight size={17} />
          </button>
          <button ref={done} aria-label="Close Preview" title="Close Preview (Esc)" onClick={leave}>
            <X size={15} />
          </button>
        </header>
        <div ref={mount} className="easel-preview-site" data-status={status}>
          {status === 'failed' ? (
            <div role="alert">
              Couldn’t load this {video ? 'video' : 'website'}.
              <button onClick={reload}>Try Again</button>
            </div>
          ) : (
            <span role="status">{status === 'loading' ? 'Loading…' : 'Preview hidden'}</span>
          )}
        </div>
      </section>
    </div>
  )
}
