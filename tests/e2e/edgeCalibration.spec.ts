import { test, expect, primary, mod } from './browser'

test.skip(process.env.ARC_NATIVE_PAGES === '0', 'The live native page is clipped by the sidebar')

test('the clipped native page beside a floating sidebar keeps saturated colors aligned', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const band = [
    '#000000',
    '#101010',
    '#202020',
    '#404040',
    '#808080',
    '#c0c0c0',
    '#f0f0f0',
    '#ffffff',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#ffff00',
    '#ff00ff',
    '#00ffff',
    '#1126a1',
    '#db494a',
    '#336699',
    '#789abc',
    '#fe9b10',
    '#004a80',
    '#101736',
    '#2b5542',
    '#924635',
    '#ccbb88',
  ]
  const view = p.locator('.page-frame.active webview')
  await d.guest(
    "(()=>{document.body.replaceChildren();document.body.style.cssText='margin:0;display:block';document.documentElement.style.cssText='background:white'; for (const color of " +
      JSON.stringify(band) +
      "){ const el=document.body.appendChild(document.createElement('div'));el.style.cssText='background:'+color+';height:22px;width:100vw' };return true })()",
  )
  await d.guestKey('S', [primary])
  await expect(p.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
  await p.mouse.move(2, 442)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, width: 228 })
  await p.mouse.move(80, 455)
  const video = view.locator('video.page-layer.painted')
  await expect(video).toBeVisible()
  const y = (await view.boundingBox())!.y
  const compare = async (name: string) => {
    const file = info.outputPath('edge-' + name + '.png')
    await d.snap(file)
    return d.app.evaluate(
      ({ nativeImage }, { file, y, n }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / 1024
        const rgb = (x: number, i: number) => {
          const b = image
            .crop({
              x: Math.round(x * scale),
              y: Math.round((y + 22 * i + 11) * scale),
              width: 1,
              height: 1,
            })
            .toBitmap()
          return [b[2], b[1], b[0]]
        }
        return Array.from({ length: n }, (_, i) => ({ strip: rgb(256, i), page: rgb(350, i) }))
      },
      { file, y, n: band.length },
    )
  }
  for (const name of ['colors', 'reversed']) {
    if (name === 'reversed')
      await d.guest(
        'document.body.replaceChildren(...Array.from(document.body.children).reverse());true',
      )
    // The thin exposed margin belongs to the clipped surface. It should
    // show the same bands as the native document, including a live change.
    const expected = name === 'colors' ? band : band.slice().reverse()
    await expect
      .poll(async () => {
        const rows = await compare(name)
        const delta = rows.flatMap(({ strip, page }, i) =>
          page.flatMap((v, c) => [
            Math.abs(strip[c] - v),
            Math.abs(v - parseInt(expected[i].slice(1 + c * 2, 3 + c * 2), 16)),
          ]),
        )
        return Math.max(...delta)
      })
      .toBeLessThan(8)
  }
  await p.keyboard.press(mod + '+s')
  await expect(p.locator('.app')).not.toHaveClass(/sidebar-hidden/)
  await expect(view.locator('.page-layer')).toHaveCount(0)
})
