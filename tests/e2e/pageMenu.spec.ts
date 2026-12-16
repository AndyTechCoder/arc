import { expect, test, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function choose(d: Desktop, target: string, ...path: string[]) {
  await pick(d, () => d.guestClick(target, [], undefined, 'right'), path)
}

test('real guest link menus open a background tab and a separate private session', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('localStorage.setItem("session","primary")')
  await choose(d, '#link', 'Open Link in New Tab')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const { items, spaces } = await d.snapshot()
  const [source, child] = spaces[0].today
  expect(items[child]).toMatchObject({ referrerId: source, pages: [{ url: d.url + 'next' }] })
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
  await expect(d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' })).toHaveCount(1)
  const next = d.app.waitForEvent('window', {
    predicate: async (win) => {
      try {
        await win.locator('.app').waitFor({ timeout: 5000 })
        return await win.evaluate(
          async () => (await window.arc.request('bootstrap', undefined)).options.mode === 'incognito',
        )
      } catch {
        return false
      }
    },
    timeout: 12000,
  })
  await choose(d, '#new', 'Open Link in Incognito Window')
  const win = await next
  await expect(win.locator('.page-frame.active.visible webview')).toHaveCount(1)
  await expect
    .poll(() =>
      win
        .locator('.page-frame.active.visible webview')
        .first()
        .evaluate((el) => (el as Electron.WebviewTag).getTitle())
        .catch(() => ''),
    )
    .toBe('Around Rome')
  expect(
    await win
      .locator('.page-frame.active.visible webview')
      .first()
      .evaluate((el) =>
        (el as Electron.WebviewTag).executeJavaScript('localStorage.getItem("session")'),
      ),
  ).toBeNull()
})
test('the native editing and selected-text menus act on the intended element', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await choose(d, 'input', 'Writing direction', 'Right to left')
  await expect.poll(() => d.guest('document.querySelector("input").dir')).toBe('rtl')
  await d.guest(
    'document.activeElement.blur();document.getSelection().selectAllChildren(document.querySelector("h1"))',
  )
  await choose(d, 'h1', 'Copy link to highlight')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe(d.url + '#:~:text=Hotel%20de%20Russie')
})

test('Capture Image lifts a 160 by 100 image, keeping its rendered resolution and the 10 pt menu gap', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(async()=>{
    const image=document.createElement('img')
    image.id="image"
    image.style="position:fixed;top:58px;right:24px;width:160px;height:100px"
    image.src="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#769ecb"/><circle cx="200" cy="90" r="56" fill="#f7e1be"/><path d="M0 190L125 84L203 149L277 97L320 147V200H0Z" fill="#264736"/></svg>')
    document.body.append(image)
    await image.decode()
  })()`)
  await choose(d, '#image', 'Copy Image')
  await expect
    .poll(() =>
      d.app.evaluate(async ({ clipboard }) => (await clipboard.read())[0]?.types.includes('image/png')),
    )
    .toBe(true)
  await choose(d, '#image', 'Capture Image…')
  const p = d.page,
    menu = p.locator('.capture-menu')
  await expect(menu).toBeVisible()
  await d.snap(info.outputPath('capture-image.png'))
  const rect = (await p.locator('.cap-lens').boundingBox())!
  const field = (await p.locator('.capture-field').boundingBox())!
  const controls = (await menu.boundingBox())!
  expect(rect.width).toBeCloseTo(160, 1)
  expect(rect.height).toBeCloseTo(100, 1)
  expect(rect.x - field.x).toBeCloseTo((field.width - 273 - 160) / 2, 1)
  expect(controls.x - (rect.x + rect.width + 4)).toBeCloseTo(10, 1)
  const scale = await p
    .locator('.cap-dim')
    .evaluate((e: HTMLImageElement) => e.naturalWidth / e.clientWidth)
  expect(
    await p
      .getByAltText('Selected area')
      .evaluate((e: HTMLImageElement) => [e.naturalWidth, e.naturalHeight]),
  ).toEqual([Math.round(160 * scale), Math.round(100 * scale)])
  await menu.getByText('Retake').click()
  await expect(menu).toHaveCount(0)
  await expect(p.locator('.cap-instructions')).toBeVisible()
})
