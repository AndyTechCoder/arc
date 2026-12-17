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
    if (editorHasArrows(event)) cursorKeys.add(event)
    for (const probe of probes) if (event.code === probe.code) return answer(probe, event)
    // Never observe ordinary typing. Only keep a shortcut until the queued
    // request has had a turn to reach this frame.
    strokes.add(event)
    window.setTimeout(() => strokes.delete(event), 32)
  },
  true,
)
