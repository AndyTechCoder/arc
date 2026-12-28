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
      player && !player.isConnected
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
      const root = node.getRootNode() as Document | ShadowRoot
      if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in root && root.mode === 'open')
        node = root.host
      else {
        const owner: Document = node.ownerDocument
        node = owner === document ? null : (owner.defaultView?.frameElement ?? null)
      }
    }
  }
}

// A page can construct a fresh Audio for every sound it plays. Keep no
// strong references to those elements and let the document listeners
// take over when a player joins the page.
export function componentPlayers(events: string[], changed: () => void) {
  const players = new Set<WeakRef<HTMLMediaElement>>()
  const connected = new WeakSet<HTMLMediaElement>()
  function forget(ref: WeakRef<HTMLMediaElement>) {
    const item = ref.deref()
    if (item) for (const event of events) item.removeEventListener(event, changed, true)
    players.delete(ref)
  }
  // A paused player can move without another media event. Return ordinary
  // elements to the document listener and stop at any closed boundary.
  function outsideDocument(item: HTMLMediaElement) {
    let root = item.getRootNode()
    if (root === item.ownerDocument) return false
    while (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in root) {
      const shadow = root as ShadowRoot
      if (shadow.mode !== 'open') return false
      root = shadow.host.getRootNode()
    }
    return item.isConnected || !connected.has(item)
  }
  function inDocuments(owners: Document[]) {
    const items: HTMLMediaElement[] = []
    for (const ref of players) {
      const item = ref.deref()
      if (!item || item.ended || !owners.includes(item.ownerDocument) || !outsideDocument(item))
        forget(ref)
      else items.push(item)
    }
    return items
  }
  function track(item: HTMLMediaElement, owners: Document[]) {
    if (!owners.includes(item.ownerDocument) || inDocuments(owners).includes(item)) return
    if (item.isConnected) connected.add(item)
    else connected.delete(item)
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
