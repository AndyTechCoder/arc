import { test, expect, primary, mod } from './browser'

test('Back exhausts the page history, then closes only the child and returns to the live opener', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const back = d.page.getByRole('button', { name: 'Back', exact: true }).first()
  await expect(back).toBeDisabled()
  await d.guest('document.querySelector("input").value="My draft"')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(back).toBeEnabled()
  const {
    spaces: [
      {
        today: [source, child],
      },
    ],
    items,
  } = await d.snapshot()
  expect(items[child]).toMatchObject({ referrerId: source })
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await back.click()
  await d.ready('Around Rome')
  await expect(back).toBeEnabled()
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('My draft')
  await expect(back).toBeDisabled()
  const result = await d.snapshot()
  expect(result.spaces[0].today).toEqual([source])
  expect(result.archive.map((a) => a.tab.id)).toEqual([child])
})

test('background links remember their opener through pin, relaunch, unpin and unrelated selections', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const source = (await d.snapshot()).spaces[0].today[0]
  await d.guestClick('#link', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const child = (await d.snapshot()).spaces[0].today[1]
  await d.ready('Hotel de Russie')
  await d.page
    .locator('[data-item="' + child + '"]')
    .first()
    .click()
  await d.ready('Italian Gardens')
  await d.guestKey('D', [primary])
  const back = () => d.page.getByRole('button', { name: 'Back', exact: true }).first()
  await expect(back()).toBeDisabled()
  expect((await d.snapshot()).items[child]).toMatchObject({ referrerId: source })
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(back()).toBeDisabled()
  await d.guestKey('D', [primary])
  await expect(back()).toBeEnabled()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await expect(back()).toBeDisabled()
  await d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' }).first().click()
  await d.ready('Italian Gardens')
  await back().click()
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})

test('Little Arc traverses history before a second Back closes its own window', async ({
  desktop: d,
}) => {
  await d.skip()
  const original = d.page
  const wait = d.app.waitForEvent('window')
  await original.keyboard.press(mod + '+Alt+n')
  d.page = await wait
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.page.getByRole('button', { name: 'Back', exact: true }).click()
  await d.ready('Hotel de Russie')
  const closed = d.page.waitForEvent('close')
  await d.guestKey('[', [primary])
  await closed
  d.page = original
  await expect(original.locator('.side-row.current')).toContainText('Getting Started')
})

test('horizontal gestures follow page history and the opener, yielding to scrollable or page-owned gestures', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const gesture = async (deltaX: number) => {
    const id = await d.page
      .locator('.page-frame.active webview')
      .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
    await d.app.evaluate(
      ({ webContents }, { id, deltaX }) => {
        const wc = webContents.fromId(id)!
        wc.focus()
        wc.sendInputEvent({
          type: 'mouseWheel',
          x: 160,
          y: 222,
          deltaX,
          deltaY: 0,
          canScroll: true,
          hasPreciseScrollingDeltas: true,
        })
      },
      { id, deltaX },
    )
    // Include the release debounce and the inter-gesture momentum fence.
    await d.page.waitForTimeout(370)
  }
  await d.guest(
    `document.body.insertAdjacentHTML("afterbegin",'<div id="strip" style="position:fixed;inset:0;overflow:auto"><div style="width:200vw;height:100px">Swipe</div></div>');strip.scrollLeft=300`,
  )
  await d.guest('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
  await gesture(99)
  await d.ready('Italian Gardens')
  await expect.poll(() => d.guest('strip.scrollLeft')).toBeLessThan(300)
  await d.guest('strip.remove(); document.documentElement.style.overscrollBehaviorX="contain"')
  await gesture(100)
  await d.ready('Italian Gardens')
  await d.guest('document.documentElement.style.overscrollBehaviorX="auto"')
  await gesture(23)
  await d.ready('Italian Gardens')
  await gesture(96)
  await d.ready('Around Rome')
  await gesture(-96)
  await d.ready('Italian Gardens')
  await gesture(96)
  await d.ready('Around Rome')
  await gesture(96)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})
