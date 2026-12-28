// Also serialized for isolated media commands. Native media events do
// not cross a shadow boundary. Discover open players on a playback start
// or a user request, never on a timer or every page mutation.
export function shadowMedia(owners: Document[]) {
  const found: HTMLMediaElement[] = []
  let remaining = 32_768
  let roots = 256
  function visit(root: Document | ShadowRoot, depth: number) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
    let element: Element | null
    while (remaining > 0 && found.length < 128 && (element = walk.nextNode() as Element | null)) {
      remaining--
      // Descend immediately. A long comments section later in the
      // document shouldn't exhaust the budget before an early player.
      if (roots && depth < 32 && element.shadowRoot) {
        roots--
        visit(element.shadowRoot, depth + 1)
      }
      if (!depth) continue
      if (
        (element.localName === 'audio' || element.localName === 'video') &&
        element.namespaceURI === 'http://www.w3.org/1999/xhtml'
      )
        found.push(element as HTMLMediaElement)
    }
  }
  for (const owner of owners) visit(owner, 0)
  return found
}

// Document.pictureInPictureElement can point to the outermost component.
// Only a matching native player can be paused, sought or returned inline.
export function isFloating(video: HTMLVideoElement) {
  return (
    video.ownerDocument.pictureInPictureElement === video ||
    (video.getRootNode() as ShadowRoot).pictureInPictureElement === video
  )
}
