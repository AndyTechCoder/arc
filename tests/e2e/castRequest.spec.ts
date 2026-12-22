import { test, expect, type Desktop } from './browser'
import { room } from '../fixtures/castRoom'
async function setup(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`
    document.cookie='sender=only'
    window.results=[]
    window.action=(url='/cast-receiver')=>{
      window.failure=''
      window.req=new PresentationRequest(url)
      window.req.start().then(connection=>{
        window.link=connection
        connection.onmessage=e=>results.push(typeof e.data==='string'?e.data:Array.from(new Uint8Array(e.data)))
        connection.onterminate=()=>results.push('ended')
      },error=>window.failure=error.name)
      return true
    }
    document.querySelector('h1').onclick=()=>action()
    true`)
  return d.page.getByRole('dialog', { name: 'Cast ' + new URL(d.url).host })
}
test('PresentationRequest names the caller, requires a gesture and reports when no receiver was found', async ({
  desktop: d,
}, info) => {
  const dialog = await setup(d)
  await d.guestClick('h1')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(new URL(d.url).host + ' wants to cast content')).toBeVisible()
  await expect(dialog.getByText('No devices found')).toBeVisible()
  expect((await dialog.boundingBox())!.height).toBe(196)
  await d.snap(info.outputPath('cast-site.png'))
  await d.page.keyboard.press('Escape')
  await expect.poll(() => d.guest('window.failure')).toBe('NotFoundError')
  await d.guest('location.assign("/passive-cast")')
  await d.ready('Passive sender')
  await expect.poll(() => d.guest('window.refusal')).toBe('InvalidAccessError')
  await expect(dialog).toHaveCount(0)
})
test('a consented web presentation has an isolated receiver, bidirectional data and a separate termination event', async ({
  desktop: d,
}) => {
  const tv = await room()
  try {
    await d.shutdown()
    await d.launch(tv.entry)
    const dialog = await setup(d)
    await d.guest('action("https://different.example/receiver")')
    const choose = dialog.getByRole('button', { name: /Living room TV/ })
    await expect(choose).toBeDisabled()
    await d.page.keyboard.press('Escape')
    await expect.poll(() => d.guest('window.failure')).toBe('NotFoundError')
    await d.guestClick('h1')
    await expect(choose).toBeEnabled()
    await d.page.keyboard.press('Escape')
    await expect.poll(() => d.guest('window.failure')).toBe('NotAllowedError')
    expect(tv.traces).toEqual([])
    await d.guestClick('h1')
    await choose.click()
    await expect.poll(() => d.guest('window.failure||window.link?.state')).toBe('connected')
    expect(await d.guest('link.url')).toBe(d.url + 'cast-receiver')
    expect(await d.guest('link instanceof PresentationConnection')).toBe(true)
    expect(await d.guest('req.reconnect(link.id).then(found=>found===link)')).toBe(true)
    expect(await d.guest('document.cookie')).toContain('sender=only')
    await d.guest('link.send("ready");link.send(new Uint8Array([2,4,12]));true')
    await expect.poll(() => d.guest('results')).toEqual(['ready||connected', [2, 4, 12]])
    // The data channel can respond before the first video packet arrives.
    await expect.poll(() => tv.frames.video.length).toBeGreaterThan(0)
    await d.page.getByRole('button', { name: 'Stop casting' }).click()
    await expect.poll(() => d.guest('window.link.state')).toBe('terminated')
    await expect.poll(() => d.guest('results')).toContain('ended')
    await expect.poll(() => tv.traces).toContain('stopped')
    await expect
      .poll(() =>
        d.app.evaluate(({ webContents }) =>
          webContents.getAllWebContents().some((w) => w.getURL().endsWith('/cast-receiver')),
        ),
      )
      .toBe(false)
  } finally {
    await tv.dispose()
  }
})
