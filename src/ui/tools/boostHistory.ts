import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Boost } from '../../shared/types'
import { get, patchWorkspace } from '../store'

// Each open editor owns its undo stack. Only a new gesture gets a
// checkpoint, even when it produces dozens of live slider updates.
export function useBoostHistory(boost: Boost | undefined) {
  const previous = useRef<Boost[]>([])
  const forward = useRef<Boost[]>([])
  const seen = useRef(boost)
  const boundary = useRef(true)
  const [canUndo, enable] = useState(false)
  function save(snapshot: Boost) {
    if (previous.current.at(-1) !== snapshot) previous.current.push(snapshot)
    if (previous.current.length > 125) previous.current.shift()
    forward.current.length = 0
    enable(true)
  }
  useLayoutEffect(() => {
    const old = seen.current
    // A Zap can also be committed from the page's shelf or its popover.
    if (old && boost && old.id === boost.id && old.hidden.length !== boost.hidden.length) save(old)
    seen.current = boost
  })
  function write(next: Boost) {
    patchWorkspace((data) => {
      const index = data.boosts.findIndex((b) => b.id === next.id)
      if (index < 0) return
      // Activation is controlled by Site Controls and Library. Undoing a
      // visual edit must never turn on a different design or its script.
      data.boosts[index] = { ...next, enabled: data.boosts[index].enabled }
    })
    seen.current = get().data.boosts.find((b) => b.id === next.id)
  }
  function edit(part: Partial<Boost>, single = true) {
    const b = seen.current
    if (!b) return
    const next = { ...b, ...part }
    if (part.size !== undefined && part.size !== b.size) delete next.zoomOverrides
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
    ;(redo ? previous : forward).current.push(current)
    enable(previous.current.length > 0)
    boundary.current = true
    write(next)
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
