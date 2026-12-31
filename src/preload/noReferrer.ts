import { contextBridge } from 'electron'

// Removing an outgoing header in Electron does not clear the referring
// URL Blink assigns to the next document. Apply the Profile choice to
// new top-level HTTP(S) pages before their first script. Embedded
// frames use the response policy and the same outgoing request filter.
function omit() {
  if (!document.referrer) return
  const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'referrer')
  if (!descriptor?.configurable) return
  Object.defineProperty(Document.prototype, 'referrer', {
    ...descriptor,
    get() {
      return ''
    },
  })
}
if (process.contextIsolated) contextBridge.executeInMainWorld({ func: omit })
else omit()
