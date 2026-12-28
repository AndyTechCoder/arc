import { isPlayer } from '../shared/nowPlaying'

// Removing a paused <audio>, its container, or its frame doesn't emit
// another media event. Follow just the branches holding the current
// player. An unrelated subtree update shouldn't scan every frame.
export function mediaAttachment(changed: () => void) {
  let current: Element | undefined
  const branch = new Set<Node>()
  function clear() {
    observer.disconnect()
    branch.clear()
    current = undefined
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const removed of record.removedNodes) {
        if (!branch.has(removed)) continue
        // Also rebind if the same player moved to a different container.
        clear()
        changed()
        return
      }
    }
  })
  return (player: HTMLMediaElement | undefined) => {
    // An off-page player has no ancestors, but its frame can still disappear.
    const element =
      player && player.getRootNode() !== player.ownerDocument
        ? (player.ownerDocument.defaultView?.frameElement ?? undefined)
        : player
    if (element === current) return
    clear()
    current = element
    let node: Element | null = element ?? null
    while (node) {
      for (let child: Node = node; child.parentNode; child = child.parentNode) {
        branch.add(child)
        observer.observe(child.parentNode, { childList: true })
      }
      const owner: Document = node.ownerDocument
      node = owner === document ? null : (owner.defaultView?.frameElement ?? null)
    }
  }
}

// A page can construct a fresh Audio for every sound it plays. Keep no
// strong references to those elements and let the document listeners
// take over when a player joins the page.
export function detachedAudio(events: string[], changed: () => void) {
  const players = new Set<WeakRef<HTMLAudioElement>>()
  function forget(ref: WeakRef<HTMLAudioElement>) {
    const item = ref.deref()
    if (item) for (const event of events) item.removeEventListener(event, changed, true)
    players.delete(ref)
  }
  function inDocuments(owners: Document[]) {
    const items: HTMLAudioElement[] = []
    for (const ref of players) {
      const item = ref.deref()
      if (
        !item ||
        item.ended ||
        !owners.includes(item.ownerDocument) ||
        item.getRootNode() === item.ownerDocument
      )
        forget(ref)
      else items.push(item)
    }
    return items
  }
  function track(item: HTMLAudioElement, owners: Document[]) {
    if (!owners.includes(item.ownerDocument) || inDocuments(owners).includes(item)) return
    if (players.size >= 32) {
      const idle = [...players].find((ref) => {
        const item = ref.deref()
        return !item || !isPlayer(item, 'none')
      })
      const discard = idle ?? players.values().next().value
      if (discard) forget(discard)
    }
    players.add(new WeakRef(item))
    for (const event of events) item.addEventListener(event, changed, true)
  }
  return { inDocuments, track }
}
