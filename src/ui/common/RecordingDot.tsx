import type { Page, SidebarItem } from '../../shared/types'
import { peekOn, type BrowserState } from '../store'

export const recordingLabel = 'Using camera or microphone'

// A Peek belongs to its opener, including while it is parked. Split
// views mark the pane with the live stream, even if a sibling has focus.
export function recordingIn(s: BrowserState, item: SidebarItem) {
  const peek = peekOn(s, item.id)
  const recordingPeek = !!(peek && s.awake[peek.id]?.media?.call)
  return (part: Page) =>
    !!s.awake[part.id]?.media?.call ||
    (recordingPeek && item.kind === 'tab' && part.id === item.activePage)
}

export function RecordingDot() {
  return (
    <span className="recording-dot" role="img" aria-label={recordingLabel} data-tip={recordingLabel} />
  )
}
