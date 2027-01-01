import { textContainer } from './translationDocuments'

// Observe only parents with untranslated text. IntersectionObserver accounts
// for clipping in same-origin frames and nested scrollers without forcing
// layout in the site's scroll handlers. Preserve FIFO order off screen.
export function translationQueue() {
  const pending = new Map<Text, { owner: Document; parent: Element }>()
  const groups = new Map<Element, { visible: boolean; nodes: Set<Text> }>()
  const visible = new Set<Text>()
  let start: (() => void) | undefined
  let fallback: ReturnType<typeof setTimeout> | undefined

  function ready() {
    clearTimeout(fallback)
    const begin = start
    start = undefined
    begin?.()
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting, intersectionRect } of entries) {
        const group = groups.get(target)
        if (!group) continue
        group.visible = isIntersecting && intersectionRect.width > 0 && intersectionRect.height > 0
        for (const node of group.nodes) {
          if (group.visible) visible.add(node)
          else visible.delete(node)
        }
      }
      if (start) ready()
    },
    { threshold: [0, 0.001] },
  )

  function drop(node: Text, owner: Document) {
    const item = pending.get(node)
    if (!item || item.owner !== owner) return
    pending.delete(node)
    visible.delete(node)
    const group = groups.get(item.parent)!
    group.nodes.delete(node)
    if (!group.nodes.size) {
      observer.unobserve(item.parent)
      groups.delete(item.parent)
    }
  }

  return {
    get size() {
      return pending.size
    },
    get reading() {
      return visible.size > 0
    },
    get waiting() {
      return !!start
    },
    add(node: Text) {
      const parent = textContainer(node)
      const previous = pending.get(node)
      if (!parent || (previous?.parent === parent && previous.owner === node.ownerDocument)) return
      if (previous) drop(node, previous.owner)
      if (pending.size >= 30_000) return
      let group = groups.get(parent)
      if (!group) {
        group = { visible: false, nodes: new Set() }
        groups.set(parent, group)
        observer.observe(parent)
      }
      group.nodes.add(node)
      if (group.visible) visible.add(node)
      pending.set(node, { parent, owner: node.ownerDocument })
    },
    drop,
    has: (node: Text) => pending.has(node),
    begin(send: () => void) {
      if (
        document.hidden ||
        groups.size <= 1 ||
        (pending.size <= 10 && [...pending.keys()].reduce((sum, node) => sum + node.length, 0) <= 530)
      )
        return send()
      start = send
      // An occluded window may not deliver intersections.
      fallback = setTimeout(ready, 100)
    },
    *take() {
      for (const queue of [visible, pending.keys()]) {
        for (const node of queue) {
          const { owner } = pending.get(node)!
          drop(node, owner)
          yield { node, owner }
        }
      }
    },
    stop() {
      clearTimeout(fallback)
      start = undefined
      observer.disconnect()
      visible.clear()
      groups.clear()
      pending.clear()
    },
  }
}
