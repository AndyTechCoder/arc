import { type RefObject, useLayoutEffect, useRef } from 'react'
import type { DeveloperEdit } from '../store'

type Edit = {
  text: string
  complete: boolean
  start: number
  end: number
  direction?: 'forward' | 'backward' | 'none'
}

// Chromium clears the undo stack when React replaces the input value with
// a completion. Keep only this open field's edits. A completion isn't a
// keystroke. Redo restores both the typed prefix and the highlighted tail.
export function useFieldHistory(
  input: RefObject<HTMLInputElement | null>,
  text: string,
  complete: boolean,
  scope: string,
  change: (next: string, complete?: boolean) => void,
  firstEdit?: DeveloperEdit,
) {
  const past = useRef<Edit[]>([])
  const future = useRef<Edit[]>([])
  const group = useRef<{ type: string; at: number; cursor: number } | undefined>(undefined)
  const selection = useRef<Edit | undefined>(undefined)
  function snapshot() {
    const field = input.current!
    return {
      text,
      complete,
      start: field.selectionStart ?? text.length,
      end: field.selectionEnd ?? text.length,
      direction: field.selectionDirection ?? undefined,
    }
  }
  function step(redo: boolean) {
    const from = redo ? future.current : past.current
    const to = redo ? past.current : future.current
    const edit = from.pop()
    if (!edit) return
    to.push(snapshot())
    group.current = undefined
    selection.current = edit
    change(edit.text, edit.complete)
  }
  function reset() {
    past.current.length = future.current.length = 0
    group.current = selection.current = undefined
  }
  const initial = useRef(firstEdit)
  useLayoutEffect(() => {
    reset()
    const first = initial.current
    if (first) {
      initial.current = undefined
      past.current.push({ ...first.before, complete: false })
      group.current = { type: first.inputType, at: performance.now(), cursor: first.start }
    }
  }, [scope])
  useLayoutEffect(() => {
    const field = input.current!
    const saved = selection.current
    if (saved) {
      selection.current = undefined
      field.setSelectionRange(saved.start, saved.end, saved.direction)
    }
    function before(event: InputEvent) {
      const type = event.inputType
      if (type === 'historyUndo' || type === 'historyRedo') {
        event.preventDefault()
        step(type === 'historyRedo')
        return
      }
      const position = snapshot()
      const last = group.current
      const at = performance.now()
      const composing = type === 'insertCompositionText'
      const continued =
        last?.type === type &&
        (composing ||
          (['insertText', 'deleteContentBackward', 'deleteContentForward'].includes(type) &&
            at - last.at < 1600 &&
            last.cursor === position.start &&
            (position.start === position.end || (complete && position.start === text.length))))
      if (!continued) {
        past.current.push(position)
        if (past.current.length > 100) past.current.shift()
      }
      future.current.length = 0
      group.current = { type, at, cursor: -1 }
    }
    function done() {
      if (group.current) group.current.cursor = field.selectionStart ?? 0
    }
    function boundary() {
      group.current = undefined
    }
    field.addEventListener('beforeinput', before)
    field.addEventListener('input', done)
    field.addEventListener('compositionend', boundary)
    field.addEventListener('pointerdown', boundary)
    return () => {
      field.removeEventListener('beforeinput', before)
      field.removeEventListener('input', done)
      field.removeEventListener('compositionend', boundary)
      field.removeEventListener('pointerdown', boundary)
    }
  })
  return step
}
