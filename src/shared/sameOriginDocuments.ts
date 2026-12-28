// Also serialized into isolated worlds for media controls and the close
// check. Keep traversal bounded. Chromium returns null for a document
// that the top frame cannot access.
export function sameOriginDocuments(root = document) {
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
