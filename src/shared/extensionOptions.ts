// Sidebar records refer to one installed extension. Never persist a
// package path, accept a renderer-supplied path, or treat chrome-extension:
// URLs as ordinary browser destinations.
export function optionsAddress(id: string) {
  return 'arc://extensions/?options=' + id
}

export function optionsId(address: string) {
  return /^arc:\/\/extensions\/\?options=([a-p]{32})$/.exec(address)?.[1]
}

// A package page receives a per-opening handle. Only the main process
// knows which installed HTML resource the handle can launch.
export function packageAddress(id: string, key: string) {
  return 'arc://extensions/?page=' + id + '.' + key
}

export function packageId(address: string) {
  return /^arc:\/\/extensions\/\?page=([a-p]{32})\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.exec(
    address,
  )?.[1]
}

export function extensionDocumentId(address: string) {
  return optionsId(address) ?? packageId(address)
}

export function extensionDocumentKey(address: string) {
  return extensionDocumentId(address) ? address : undefined
}
