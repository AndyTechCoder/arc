import { test, expect } from './browser'
import { fixture } from './hoverFixture'
import { pick } from './nativeMenu'

test('a story opens a 300pt preview after resting, grows into facts and shares text and a 3× image', async ({
  desktop: d,
}, info) => {
  const { p, move, card, calls } = await fixture(d)
  const anchor = await move('#story')
  await p.waitForTimeout(460)
  await expect(card).toHaveCount(0)
  expect(await calls()).toEqual([])
  await expect(card.locator('.answer-loading')).toBeVisible()
  await expect(card).toHaveCSS('width', '300px')
  await expect(card).toHaveCSS('height', '52px')
  await expect(card.locator('.answer-fact')).toHaveCount(3)
  await expect(card.locator('img')).toHaveCSS('height', '100px')
  await expect(card.locator('strong')).toHaveText('The Gardens of Rome')
  await d.snap(info.outputPath('story-preview.png'))
  const b = (await card.boundingBox())!
  expect(b.x).toBeCloseTo(Math.round(anchor.x) - 7, 0)
  expect(b.y).toBeCloseTo(Math.round(anchor.bottom) + 6, 0)
  const headers = (await calls()).map((line) => JSON.parse(line))
  expect(headers).toHaveLength(2)
  expect(headers.map((r) => r.path)).toEqual(['/gardens', '/banner.png'])
  expect(headers[0].headers).toMatchObject({ Host: 'story.example.org', 'Sec-Purpose': 'prefetch' })
  expect(JSON.stringify(headers)).not.toMatch(/cookie|referer|news\.ycombinator\.com/i)
  const button = card.getByRole('button', { name: 'Share preview' })
  await button.hover()
  await pick(d, button, ['Copy as Text'], false, 'left')
  await expect
    .poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toContain('📄 Overview: Villa Borghese')
  await pick(d, button, ['Copy as Image'], false, 'left')
  await expect
    .poll(() =>
      d.app.evaluate(async ({ clipboard, nativeImage }) => {
        const [image] = await clipboard.read()
        if (!image?.types.includes('image/png')) return
        const blob = await image.getType('image/png')
        return nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).getSize().width
      }),
    )
    .toBe(912)
  await p.mouse.move(50, 80)
  await expect(card).toHaveCount(0)
})

test('hold Shift on entry for other links, avoid local destinations, turn up at the bottom', async ({
  desktop: d,
}, info) => {
  const { p, card, move, calls } = await fixture(d)
  await move('#same')
  await d.guestKey('Shift', ['shift'])
  await p.waitForTimeout(1280)
  expect(await calls()).toEqual([])
  await move('h1')
  await move('#same', true)
  await expect(card.locator('.answer-small')).toHaveCSS('height', '86px')
  await expect(card).toContainText('news.ycombinator.com/item?id=12')
  await d.snap(info.outputPath('same-site-preview.png'))
  await move('#bad', true)
  await expect(card).toHaveCount(0)
  await expect(card).toHaveText('No preview available')
  expect(await calls()).toHaveLength(1)
  const anchor = await move('#bottom', true)
  await expect(card.locator('.answer-fact')).toHaveCount(3)
  await expect(card).toHaveClass(/above/)
  await d.snap(info.outputPath('bottom-preview.png'))
  const b = (await card.boundingBox())!
  expect(b.y + b.height).toBeCloseTo(Math.round(anchor.y) - 6, 0)
  await d.guest('document.querySelector("#bottom").remove()')
  await expect(card).toHaveCount(0)
})

test('automatic previews follow result selectors, reset on movement and ignore untrusted page events', async ({
  desktop: d,
}) => {
  test.slow()
  const { p, card, move, calls } = await fixture(d)
  await d.open('https://www.google.com/search?q=the+gardens')
  await d.ready('Links to Rome')
  await move('#story')
  await d.guest(
    `for (const type of ['pointerover','pointermove'])document.querySelector('#organic').dispatchEvent(new PointerEvent(type,{bubbles:true,shiftKey:true}))`,
  )
  await p.waitForTimeout(1250)
  expect(await calls()).toEqual([])
  await move('#organic')
  await p.waitForTimeout(350)
  await move('h1')
  await p.waitForTimeout(930)
  expect(await calls()).toEqual([])
  await move('#organic')
  await expect(card.locator('strong')).toHaveText('The Gardens of Rome')
  await d.guest('document.querySelector("#organic").href="https://unrelated.example.org/"')
  await expect(card).toHaveCount(0)
  await d.open('https://x.com/home')
  await d.ready('Links to Rome')
  await d.guest(`document.querySelector('.titleline').dataset.testid="tweetText"
    Object.assign(document.querySelector('#story'),{role:'link',target:'_blank'})`)
  await move('#story')
  await expect(card.locator('strong')).toHaveText('The Gardens of Rome')
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  expect(await calls()).toHaveLength(4)
})

test('a destination on the local network or a removed hover target cannot supply a stale preview', async ({
  desktop: d,
}) => {
  const { p, card, move, calls } = await fixture(d)
  await d.guest(`document.querySelector('#bad').href='https://private.example.org/page'`)
  await move('#bad', true)
  await expect(card).toHaveText('No preview available')
  expect(await calls()).toHaveLength(0)
  await move('#story')
  await expect(card.locator('.answer-loading')).toBeVisible()
  await d.guest('document.querySelector(".titleline").remove()')
  await expect(card).toHaveCount(0)
  await p.waitForTimeout(600)
  await expect(card).toHaveCount(0)
})

test('a preview follows the magnified link and closes when the viewport changes', async ({
  desktop: d,
}, info) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Requires an independent page viewport.')
  const { card, move } = await fixture(d)
  await d.guest('document.getElementById("story").style="position:absolute;left:206px;top:163px"')
  await d.guestPinch(1.7)
  await expect.poll(() => d.guest<number>('visualViewport.scale')).toBeGreaterThan(1.5)
  const anchor = await move('#story')
  await expect(card.locator('strong')).toHaveText('The Gardens of Rome')
  await expect
    .poll(async () => {
      const b = (await card.boundingBox())!
      return Math.max(
        Math.abs(b.x - Math.round(anchor.x) + 7),
        Math.abs(b.y - Math.round(anchor.bottom) - 6),
      )
    })
    .toBeLessThan(1)
  await d.snap(info.outputPath('magnified-preview.png'))
  await d.guestPinch(0.5)
  await expect.poll(() => d.guest<number>('visualViewport.scale')).toBeCloseTo(1, 2)
  await expect(card).toHaveCount(0)
})

test('Shift-hover follows SVG and image map regions and dismisses a changed destination', async ({
  desktop: d,
}) => {
  const { card, move } = await fixture(d)
  const images =
    '<section style="position:fixed;left:64px;top:185px;z-index:3"><svg width="163" height="62"><a id="chart" href="https://story.example.org/gardens"><rect id="region" width="160" height="60" fill="navy"/></a></svg><img id="photo" width="132" height="60" usemap="#map" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="><map name="map"><area id="hotspot" shape="rect" coords="3,7,90,49" href="https://story.example.org/gardens"></map></section>'
  await d.guest(`document.body.insertAdjacentHTML('afterbegin',${JSON.stringify(images)})`)
  for (const [image, link] of [
    ['region', 'chart'],
    ['photo', 'hotspot'],
  ]) {
    const anchor = await move('#' + image, true)
    await expect(card.locator('strong')).toHaveText('The Gardens of Rome', { timeout: 4250 })
    await expect
      .poll(async () =>
        Math.abs(
          (await card.boundingBox())!.y - Math.round(anchor.bottom) + (image === 'photo' ? 11 : 0) - 6,
        ),
      )
      .toBeLessThan(1)
    await d.guest(`document.getElementById('${link}').setAttribute('href','/moved')`)
    await expect(card, link).toHaveCount(0)
  }
})
