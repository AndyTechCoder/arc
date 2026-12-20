import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Boost } from '../../shared/types'
import { setBoostEnabled } from '../../shared/boost'
import { get, patchWorkspace } from '../store'

// Each open editor owns its undo stack. Only a new gesture gets a
// checkpoint, even when it produces dozens of live slider updates.
type Checkpoint = { snapshot: Boost; alternate?: string }

function alternateFor(b?: Boost) {
  if (!b || b.enabled) return
  return get().data.boosts.find(
    (other) =>
      other.id !== b.id && b.host === other.host && b.profileId === other.profileId && other.enabled,
  )?.id
}

export function useBoostHistory(boost: Boost | undefined) {
  const previous = useRef<Checkpoint[]>([])
  const forward = useRef<Checkpoint[]>([])
  const active = useRef(alternateFor(boost))
  const seen = useRef(boost)
  const boundary = useRef(true)
  const [canUndo, enable] = useState(false)
  function save(snapshot: Boost) {
    if (previous.current.at(-1)?.snapshot !== snapshot)
      previous.current.push({ snapshot, alternate: active.current })
    if (previous.current.length > 125) previous.current.shift()
    forward.current.length = 0
    enable(true)
  }
  useLayoutEffect(() => {
    const old = seen.current
    // A Zap can also be committed from the page's shelf or its popover.
    if (old && boost && old.id === boost.id && old.hidden.length !== boost.hidden.length) save(old)
    seen.current = boost
    active.current = alternateFor(boost)
  })
  function write(next: Boost, alternate?: string) {
    patchWorkspace((data) => {
      const index = data.boosts.findIndex((b) => b.id === next.id)
      if (index >= 0) {
        setBoostEnabled(data, next.id, next.enabled)
        data.boosts[index] = next
        if (
          !next.enabled &&
          alternate &&
          data.boosts.some(
            (b) => b.id === alternate && b.host === next.host && b.profileId === next.profileId,
          )
        )
          setBoostEnabled(data, alternate, true)
      }
    })
    seen.current = get().data.boosts.find((b) => b.id === next.id)
    active.current = alternateFor(seen.current)
  }
  function edit(part: Partial<Boost>, single = true) {
    const b = seen.current
    if (!b) return
    const next = { ...b, enabled: true, ...part }
    if ((Object.keys(next) as (keyof Boost)[]).every((key) => b[key] === next[key])) return
    if (single || boundary.current) save(b)
    boundary.current = single
    write(next)
  }
  function step(redo = false) {
    const current = seen.current
    if (!current) return
    const next = (redo ? forward : previous).current.pop()
    if (!next) return
    ;(redo ? previous : forward).current.push({ snapshot: current, alternate: active.current })
    enable(previous.current.length > 0)
    boundary.current = true
    write(next.snapshot, next.alternate)
  }
  useEffect(() => {
    function undo(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.altKey || !(e.metaKey || e.ctrlKey)) return
      if (e.key.toLowerCase() !== 'z' || get().panel?.kind !== 'boost') return
      const el = e.target
      if (
        el instanceof HTMLElement &&
        (el.isContentEditable || el.matches('textarea,input:not([type=range])'))
      )
        return
      e.preventDefault()
      step(e.shiftKey)
    }
    document.addEventListener('keydown', undo)
    return () => document.removeEventListener('keydown', undo)
  }, [])
  return {
    edit,
    canUndo,
    undo: () => step(),
    startGesture: () => {
      boundary.current = true
    },
  }
}
