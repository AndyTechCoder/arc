// Sidebar records refer to one installed extension. Never persist a
// package path, accept a renderer-supplied path, or treat chrome-extension:
// URLs as ordinary browser destinations.
export function optionsAddress(id: string) {
  return 'arc://extensions/?options=' + id
}

export function optionsId(address: string) {
  return /^arc:\/\/extensions\/\?options=([a-p]{32})$/.exec(address)?.[1]
}
