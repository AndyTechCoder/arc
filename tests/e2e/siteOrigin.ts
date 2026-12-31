import type { Desktop } from './browser'

// Real HTTPS origins for Site Control and PiP. Resolve both hosts in the
// disposable Profile without loading a remote page or changing TLS trust.
export const secureSite = 'https://hotel.example/'
export async function serveSites(d: Desktop, address = secureSite) {
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(
    ({ session }, { id, host }) => {
      session.fromPartition('persist:arc-' + id).protocol.handle('https', (request) => {
        const url = new URL(request.url)
        if (!['hotel.example', 'studio.example', host].includes(url.host)) return Response.error()
        const title = url.search ? 'A postcard from Rome' : 'Hotel de Russie'
        return new Response('<!doctype html><title>' + title + '</title><body><h1>' + title + '</h1>', {
          headers: { 'Content-Type': 'text/html' },
        })
      })
    },
    { id, host: new URL(address).host },
  )
  return address
}

export async function openSiteCard(d: Desktop) {
  await d.page.locator('.sidebar .address').hover()
  await d.page.locator('.sidebar .site-trigger').click()
}
