import { useEffect, useRef, useState } from 'react'
import { validLayout } from '../../shared/capture'
import { webURL } from '../../shared/urls'
import type { Easel, EaselObject, ID } from '../../shared/types'
import { current, notifyError, request, toast, useUI } from '../store'
import { DialogSheet } from '../common/DialogSheet'
import { loadImage } from './easelDrawing'

type Entry = { token?: string; revision: number }

function close(entry: Entry) {
  if (entry.token) void request('liveCapture', { op: 'stop', token: entry.token }).catch(() => {})
}
function without<T>(source: Map<ID, T>, id: ID) {
  if (!source.has(id)) return source
  const map = new Map(source)
  map.delete(id)
  return map
}

// Only the editor can initiate a live session. Restored documents contain
// the original capture and layout, never an instruction to open a site.
export function useLiveCards(doc: Easel) {
  const active = useUI((state) => {
    const { tab, page } = current(state)
    const url = 'arc://easel/' + doc.id
    return (
      state.options.mode === 'browser' &&
      (page?.url === url || (!state.peek && !!tab?.pages.some((p) => p.url === url)))
    )
  })
  const streams = useRef(new Map<ID, Entry>())
  const [images, paint] = useState(new Map<ID, HTMLImageElement>())
  const [enabled, show] = useState(new Map<ID, string>())
  const accepted = useRef(false)
  const [confirm, ask] = useState<EaselObject>()
  function stop(id: ID) {
    show((map) => without(map, id))
    paint((map) => without(map, id))
    const entry = streams.current.get(id)
    if (entry) {
      streams.current.delete(id)
      close(entry)
    }
  }
  function start(item: EaselObject) {
    if (!active || !item.source || !validLayout(item.source) || !webURL(item.source.url)) return
    if (!accepted.current) {
      ask(item)
      return
    }
    const address = item.source.url
    show((map) => new Map(map).set(item.id, address))
  }
  function toggle(item: EaselObject) {
    if (enabled.has(item.id)) stop(item.id)
    else start(item)
  }
  useEffect(() => {
    const running = streams.current
    const unsubscribe = window.arc.on('liveImage', (message) => {
      const stream = Array.from(running).find(([, val]) => val.token === message.token)
      if (!stream) return
      const [id, entry] = stream
      if (message.error) {
        stop(id)
        toast('Couldn’t load the website. Kept the screenshot.')
        return
      }
      if (!message.image) return
      const revision = ++entry.revision
      void loadImage(message.image)
        .then((img) => {
          if (running.get(id) === entry && entry.revision === revision)
            paint((map) => new Map(map).set(id, img))
        })
        .catch(() => {})
    })
    return () => {
      unsubscribe()
      for (const entry of running.values()) close(entry)
      running.clear()
    }
  }, [doc.id])
  useEffect(() => {
    for (const [id, address] of enabled) {
      const source = doc.objects.find((o) => o.id === id)?.source
      if (!source || !validLayout(source) || source.url !== address) {
        stop(id)
        continue
      }
      const running = streams.current
      if (!active) {
        const entry = running.get(id)
        if (entry) {
          running.delete(id)
          close(entry)
          paint((map) => without(map, id))
        }
        continue
      }
      if (running.has(id)) continue
      const entry: Entry = { revision: 0 }
      running.set(id, entry)
      void request('liveCapture', { op: 'start', item: id, doc: doc.id })
        .then((token) => {
          if (!token) throw Error('Couldn’t load the website. Kept the screenshot.')
          entry.token = token
          if (running.get(id) !== entry) close(entry)
        })
        .catch((error) => {
          if (running.get(id) !== entry) return
          stop(id)
          notifyError(error)
        })
    }
  }, [active, doc.id, doc.objects, enabled])
  function click(item: EaselObject, x: number, y: number) {
    const token = streams.current.get(item.id)?.token
    if (token && images.has(item.id))
      void request('liveCapture', {
        op: 'press',
        token,
        x: (x - item.x) / item.width,
        y: (y - item.y) / item.height,
      }).catch(notifyError)
  }
  function refresh() {
    for (const { token } of streams.current.values())
      if (token) void request('liveCapture', { op: 'reload', token }).catch(notifyError)
  }
  const prompt = confirm && (
    <DialogSheet
      variant="export"
      title="Replace this screenshot with the live website?"
      action="Show Live Website"
      onCancel={() => ask(undefined)}
      onConfirm={() => {
        accepted.current = true
        ask(undefined)
        start(confirm)
      }}
    >
      <p>
        The site opens without your sign-ins while this Easel is visible. Choose Show Screenshot to
        switch back.
      </p>
    </DialogSheet>
  )
  return { click, images, enabled, toggle, refresh, prompt }
}
