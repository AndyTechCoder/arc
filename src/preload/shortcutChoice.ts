import { ipcRenderer } from 'electron'

// Chromium can deliver the keydown before the associated IPC packet or
// after it. Pair them locally, once, then let the page finish dispatching
// (including capture listeners that stop propagation). Only a token and a
// boolean are returned. Neither text nor key values are sent to the host.
type Probe = { token: number; code: string }
const probes = new Set<Probe>()
const strokes = new Set<KeyboardEvent>()
const cursorKeys = new WeakSet<KeyboardEvent>()
function editorHasArrows(event: KeyboardEvent) {
  if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') return false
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

function answer(probe: Probe, event: KeyboardEvent) {
  probes.delete(probe)
  strokes.delete(event)
  window.setTimeout(
    () =>
      ipcRenderer.send(
        'arc:page-key-result',
        probe.token,
        event.defaultPrevented || cursorKeys.has(event),
      ),
    0,
  )
}
ipcRenderer.on('arc:page-key', (_, probe: Probe) => {
  for (const event of strokes) if (event.code === probe.code) return answer(probe, event)
  probes.add(probe)
  window.setTimeout(() => probes.delete(probe), 500)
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
    if (editorHasArrows(event)) {
      cursorKeys.add(event)
      preserveLineMovement(event)
    }
    for (const probe of probes) if (event.code === probe.code) return answer(probe, event)
    // Never observe ordinary typing. Only keep a shortcut until the queued
    // request has had a turn to reach this frame.
    strokes.add(event)
    window.setTimeout(() => strokes.delete(event), 32)
  },
  true,
)
