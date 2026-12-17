import { test, expect, mod } from './browser'

test('the preference turns on a 20 pt grip below the developer bar without stealing a link, selection or button click', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const window = await d.app.browserWindow(p)
  await window.evaluate((w) => w.setBounds({ x: 40, y: 90, width: 824, height: 550 }))
  const next = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Comma')
  const prefs = await next
  await prefs.getByRole('tab', { name: 'Advanced' }).click()
  const option = prefs.getByRole('switch', { name: 'Allow window dragging from the top of webpages' })
  await expect(option).not.toBeChecked()
  await option.click()
  await expect.poll(async () => (await d.snapshot()).settings.dragFromTop).toBe(true)
  const settings = await d.app.browserWindow(prefs)
  await settings.evaluate((w) => w.close())
  await settings.dispose()
  await window.evaluate((w) => w.focus())
  await d.open()
  await d.ready('Hotel de Russie')
  const web = p.locator('.page-frame.visible webview')
  await expect.poll(() => web.boundingBox()).toMatchObject({ x: 228, y: 50, width: 586 })
  await d.guest(`
 document.body.insertAdjacentHTML('afterbegin', '<nav style="position:fixed;display:flex;inset:0 0 auto;height:64px"><button id="arrow" style="cursor:default;width:150px">Press</button><a id="hand" style="width:140px;margin:0;cursor:pointer">A link</a><input id="text" value="select these words" style="width:136px;height:20px;font:13px/18px Arial;padding:0;cursor:text"><div style="flex:1;cursor:default"></div></nav>')
 window.clicks=0
 document.getElementById('arrow').onclick=()=>++window.clicks
 true`)
  async function drag(x: number, y: number, distance = 56) {
    const area = (await web.boundingBox())!
    await p.mouse.move(area.x + x, area.y + y)
    await d.guest(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    )
    await p.mouse.down()
    await p.mouse.move(area.x + x + (distance > 0 ? 1 : -1), area.y + y)
    await p.mouse.move(area.x + x + distance, area.y + y)
    // CDP moves the mouse in window coordinates. Let AppKit publish
    // a changed window origin to the guest before the release arrives.
    // A single run-loop turn can otherwise deliver the up to the old frame.
    await d.guest(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    )
    await p.mouse.up()
  }
  const position = () => window.evaluate((w) => w.getPosition())
  const [origin, top] = await position()
  // Wait for the newly inserted control to participate in the native
  // hit-test before pressing. DOM readiness precedes the compositor.
  await expect
    .poll(async () => {
      const area = (await web.boundingBox())!
      await p.mouse.move(area.x + 39, area.y + 20)
      await p.mouse.move(area.x + 40, area.y + 20)
      return d.guest('document.getElementById("arrow").matches(":hover")')
    })
    .toBe(true)
  await drag(40, 20)
  await expect.poll(() => d.guest('window.clicks')).toBe(1)
  await drag(172, 10)
  await drag(296, 10)
  await expect
    .poll(() =>
      d.guest(
        'document.getElementById("text").selectionEnd-document.getElementById("text").selectionStart',
      ),
    )
    .toBeGreaterThan(0)
  await drag(581, 7, -32)
  expect(await position()).toEqual([origin, top])
  await drag(40, 19)
  await expect.poll(position).toEqual([origin + 55, top])
  await expect.poll(() => d.guest('window.clicks')).toBe(2)
  await window.dispose()
})
