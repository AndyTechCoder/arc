import { shortcutCode, pageKeyTimeout, type PageKeyProbe as Probe } from '../shared/shortcutCode'
import { ipcRenderer } from 'electron'

// Chromium can deliver the keydown before the associated IPC packet or
// after it. Pair them locally, once, then let the page finish dispatching
// (including capture listeners that stop propagation). Only a token and a
// boolean are returned. Neither text nor key values are sent to the host.
function matches(probe: Probe, event: KeyboardEvent) {
  return (
    probe.code === event.code &&
    probe.shift === event.shiftKey &&
    probe.control === event.ctrlKey &&
    probe.meta === event.metaKey &&
    probe.alt === event.altKey &&
    probe.repeat === event.repeat
  )
}
const probes = new Set<Probe>()
const strokes = new Set<KeyboardEvent>()
const editorKeys = new WeakSet<KeyboardEvent>()
function editorOwnsKey(event: KeyboardEvent, code: string) {
  if (code !== 'ArrowLeft' && code !== 'ArrowRight' && code !== 'KeyZ') return false
  // Capture the target before a listener can blur or remove the control.
  // Native cursor movement does not set KeyboardEvent.defaultPrevented.
  return (
    document.designMode === 'on' ||
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          (node.isContentEditable ||
            node.matches(
              'input,textarea,select,[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"]',
            )),
      )
  )
}
// A key equivalent forwarded from the embedding Mac window arrives
// without Cocoa's moveToLeftEndOfLine: selector. Let sites consume it
// first, then ask Blink to move along the line it actually rendered.
// Selection.modify also understands wrapping, RTL and shadow editors.
function preserveLineMovement(event: KeyboardEvent) {
  if (!event.metaKey || event.ctrlKey || event.altKey || process.platform !== 'darwin') return
  const editor = event
    .composedPath()
    .find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        (node.isContentEditable ||
          node instanceof HTMLInputElement ||
          node instanceof HTMLTextAreaElement),
    )
  if (!editor || (!editor.isContentEditable && (editor as HTMLInputElement).selectionStart == null))
    return
  const position = () => {
    if (editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement)
      return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
    const sel = window.getSelection()
    return [sel?.anchorNode, sel?.anchorOffset, sel?.focusNode, sel?.focusOffset]
  }
  const before = position()
  window.setTimeout(() => {
    if (
      event.defaultPrevented ||
      !document.hasFocus() ||
      !editor.isConnected ||
      !editor.matches(':focus-within')
    )
      return
    if (position().some((v, i) => v !== before[i])) return
    window
      .getSelection()
      ?.modify(
        event.shiftKey ? 'extend' : 'move',
        event.code === 'ArrowLeft' ? 'left' : 'right',
        'lineboundary',
      )
  }, 0)
}

// Some embedded views deliver the key without a platform editing
// selector. Keep native typing history in the editor, even in that case.
// Track whether Blink actually handled it without reading the field.
const edits = new WeakMap<KeyboardEvent, { editor?: HTMLElement; handled: boolean }>()
function trackUndo(event: KeyboardEvent) {
  const editor = event
    .composedPath()
    .find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        (node.isContentEditable ||
          node instanceof HTMLInputElement ||
          node instanceof HTMLTextAreaElement),
    )
  const edit = { editor, handled: false }
  edits.set(event, edit)
  const observe = (e: Event) => {
    if (!(e instanceof InputEvent) || (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo'))
      return
    // Blink can target the last edited control even after it has lost
    // focus. Leave that draft intact when the keystroke began on the page.
    if (!editorKeys.has(event) && e.type === 'beforeinput' && e.cancelable && !event.defaultPrevented)
      e.preventDefault()
    else edit.handled = true
  }
  window.addEventListener('beforeinput', observe, true)
  window.addEventListener('input', observe, true)
  window.setTimeout(() => {
    window.removeEventListener('beforeinput', observe, true)
    window.removeEventListener('input', observe, true)
  }, 0)
}
function answer(probe: Probe, event: KeyboardEvent) {
  probes.delete(probe)
  strokes.delete(event)
  window.setTimeout(() => {
    const edit = probe.editing && edits.get(event)
    if (
      edit &&
      !edit.handled &&
      !event.defaultPrevented &&
      edit.editor?.isConnected &&
      document.hasFocus() &&
      edit.editor.matches(':focus-within')
    )
      document.execCommand(event.shiftKey ? 'redo' : 'undo')
    ipcRenderer.send(
      'arc:page-key-result',
      probe.token,
      event.defaultPrevented || editorKeys.has(event) || !!(edit && edit.handled),
    )
  }, 0)
}
ipcRenderer.on('arc:page-key', (_, probe: Probe) => {
  for (const event of strokes) if (matches(probe, event)) return answer(probe, event)
  probes.add(probe)
  window.setTimeout(() => probes.delete(probe), pageKeyTimeout)
})
window.addEventListener(
  'keydown',
  (event) => {
    if (!event.isTrusted || event.isComposing || /^(Meta|Alt|Control|Shift)$/.test(event.key)) return
    if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      event.key !== 'Escape' &&
      !/^F\d+$/.test(event.code)
    )
      return
    const code = shortcutCode(event)
    // Browser-managed dismissal of a dialog, popover or search field can
    // consume Escape without cancelling keydown. Check before dispatch.
    if (
      event.key === 'Escape' &&
      (document.querySelector(
        'dialog:modal,[popover=auto]:popover-open,[popover=""]:popover-open,[popover=hint]:popover-open',
      ) ||
        (event.target instanceof HTMLInputElement &&
          event.target.type === 'search' &&
          event.target.value))
    )
      editorKeys.add(event)
    if (
      code === 'KeyZ' &&
      !event.altKey &&
      (process.platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
    )
      trackUndo(event)
    if (editorOwnsKey(event, code)) {
      editorKeys.add(event)
      if (code !== 'KeyZ') preserveLineMovement(event)
    }
    for (const probe of probes) if (matches(probe, event)) return answer(probe, event)
    // An Undo/Redo decision may still be in flight while the sidebar
    // rearranges. Keep only those non-repeating edits for the lifetime of
    // the request. Unmatched page shortcuts expire after two frames.
    strokes.add(event)
    window.setTimeout(
      () => strokes.delete(event),
      edits.has(event) && !event.repeat ? pageKeyTimeout : 32,
    )
  },
  true,
)
