// Also serialized into the isolated world that owns automatic PiP. Traverse
// the same document tree for player controls and for tab switches. Chromium
// returns null for frames the top document cannot access.
export function mediaDocuments(root = document) {
  const documents = [root]
  for (const owner of documents) {
    for (const frame of owner.querySelectorAll<HTMLIFrameElement>('iframe,frame')) {
      const child = frame.contentDocument
      if (child) documents.push(child)
      if (documents.length >= 64) return documents
    }
  }
  return documents
}
