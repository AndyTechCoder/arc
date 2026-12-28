// Removing a paused <audio>, its container, or its frame doesn't emit
// another media event. Follow just the branches holding the current
// player. An unrelated subtree update shouldn't scan every frame.
export function mediaAttachment(changed: () => void) {
  let current: HTMLMediaElement | undefined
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
  return (element: HTMLMediaElement | undefined) => {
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
