import { useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { EditorModel, EditorStart, EditorAction, PanelInput } from '../../shared/boostPanel'
import type { Boost } from '../../shared/types'
import { BoostSurface } from './BoostSurface'

declare global {
  interface Window {
    boostPanel: {
      start(
        ready: (start: EditorStart) => void,
        model: (value: EditorModel, sequence: number) => void,
        inset: (offset: number) => void,
      ): void
      send(input: PanelInput): void
      menu(saved: boolean, edited: boolean): Promise<string | null>
    }
  }
}

const { start, send, menu } = window.boostPanel
let sequence = 0
let receive: (value: EditorModel, ack: number) => void
let move: (offset: number) => void
const pending = new Map<number, Partial<Boost>>()

function Editor({ initial }: { initial: EditorStart }) {
  const [model, change] = useState(initial.model)
  const [inset, offset] = useState(0)
  function dispatch(action: EditorAction) {
    const id = ++sequence
    // Keep a drag and the CSS caret local. An acknowledgement for an
    // earlier edit must not pull either back by one frame.
    if (action.kind === 'edit') {
      const patch = action.patch
      pending.set(id, patch)
      change((m) => ({ ...m, boost: { ...m.boost, ...patch } }))
    }
    send({ kind: 'action', sequence: id, action })
  }
  useLayoutEffect(() => {
    move = offset
    receive = (value, ack) => {
      const b = { ...value.boost }
      for (const [id, patch] of pending) {
        if (id <= ack) pending.delete(id)
        else Object.assign(b, patch)
      }
      change({ ...value, boost: b })
    }
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        dispatch({ kind: 'command', command: 'escape' })
      } else if ((initial.mac ? e.metaKey : e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        dispatch({ kind: 'command', command: 'done' })
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        if (
          e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.matches('textarea,input:not([type=range])'))
        )
          return
        e.preventDefault()
        dispatch({ kind: 'command', command: e.shiftKey ? 'redo' : 'undo' })
      }
    }
    window.addEventListener('keydown', key)
    send({ kind: 'ready' })
    return () => window.removeEventListener('keydown', key)
  }, [])
  const paint = () => send({ kind: 'paint' })
  return (
    <div
      className={[
        'app palette-window boost-utility',
        initial.mac ? 'mac' : '',
        model.dark ? 'dark' : '',
        model.animations ? '' : 'reduce-motion',
      ].join(' ')}
      onPointerOver={(e) => {
        const el = e.target instanceof Element && e.target.closest<HTMLElement>('[data-tip]')
        if (el && !el.title) el.title = el.dataset.tip ?? ''
      }}
      onAnimationEnd={paint}
      onTransitionEnd={paint}
    >
      <BoostSurface
        model={model}
        masks={initial.masks}
        send={dispatch}
        menu={menu}
        floating={send}
        inset={inset}
      />
    </div>
  )
}

start(
  (initial) => createRoot(document.getElementById('root')!).render(<Editor initial={initial} />),
  (model, ack) => receive(model, ack),
  (offset) => move(offset),
)
