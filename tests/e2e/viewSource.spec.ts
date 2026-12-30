import { test, expect, mod, primary, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

async function expectSource(d: Desktop, url: string, title = 'Hotel de Russie') {
  const display = 'view-source:' + url
  const address = d.page.locator('.page-frame.active webview')
  await expect
    .poll(() =>
      address
        .first()
        .evaluate((webview) => (webview as Electron.WebviewTag).getURL())
        .catch(() => ''),
    )
    .toBe(display)
  await expect
    .poll(() => d.guest<string>('document.body.innerText').catch(() => ''))
    .toContain('<title>' + title + '</title>')
  expect(await d.guest<boolean>("!!document.querySelector('h1, input[name=notes]')")).toBe(false)
  const { spaces, items } = await d.snapshot()
  const current = items[spaces[0].activeId!]
  expect(current).toMatchObject({ kind: 'tab', pages: [{ url: display }] })
  await expect(d.page.locator('.address-body')).toContainText('view-source:')
}

test('View Source opens a foreground Today tab, keeps the original document and survives restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const url = d.url
  await d.open(url)
  await d.ready('Hotel de Russie')
  await d.guest(`document.querySelector('input').value="Do not reset"`)
  const before = (await d.snapshot()).spaces[0]
  const windowCount = () => d.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
  const count = await windowCount()
  await d.guestKey('U', [primary, 'alt'])
  await expect
    .poll(async () => (await d.snapshot()).spaces[0].today.length)
    .toBe(before.today.length + 1)
  await expectSource(d, url)
  expect(await windowCount()).toBe(count)
  await d.snap(info.outputPath('page-source.png'))
  await d.guestKey('U', [primary, 'alt'])
  await d.guestKey('L', [primary])
  await expect(d.page.locator('.command input')).toHaveValue('view-source:' + url)
  await d.page.keyboard.press('Escape')
  expect((await d.snapshot()).spaces[0].today.length).toBe(before.today.length + 1)
  await expect(d.page.locator('.command input')).toHaveCount(0)
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Do not reset')
  await pick(d, () => d.guestClick('h1', [], undefined, 'right'), ['View Page Source'])
  await expectSource(d, url)
  await d.restart()
  await expectSource(d, url)
  await applicationAction(d, 'reload')
  await expectSource(d, url)
})

test('The Command Bar can visit, leave and return to a source document without logging it as a website', async ({
  desktop: d,
}) => {
  await d.skip()
  const url = d.url + 'next'
  await d.open('view-source:' + url)
  await expectSource(d, url, 'Italian Gardens')
  const space = (await d.snapshot()).spaces[0]
  const visits = () =>
    d.page.evaluate(
      async (profileId) =>
        (await window.arc.request('history', { profileId, query: '' })).map((row) => row.url),
      space.profileId,
    )
  await d.guestKey('L', [primary])
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await expect.poll(visits).toContain(d.url)
  await applicationAction(d, 'back')
  await expectSource(d, url, 'Italian Gardens')
  await applicationAction(d, 'forward')
  await d.ready('Hotel de Russie')
  await d.page.locator('.address-body').click()
  await d.enter('view-source:' + d.url + 'redirect')
  await expectSource(d, url, 'Italian Gardens')
  expect((await d.snapshot()).spaces[0].today).toEqual(space.today)
  expect((await visits()).filter((address) => address.includes(d.url))).toEqual([d.url])
})

test('Restoring a mixed history never opens a former source view as a website', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.page.locator('.address-body').click()
  await d.enter('view-source:' + d.url + 'next')
  await expectSource(d, d.url + 'next', 'Italian Gardens')
  await d.page.locator('.address-body').click()
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await applicationAction(d, 'back')
  await d.ready('Around Rome')
  await applicationAction(d, 'forward')
  await d.ready('Hotel de Russie')
})

test('An Incognito source tab stays in the private window and out of the regular workspace', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const next = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Shift+n')
  d.page = await next
  const url = d.url + 'elsewhere'
  await d.enter(url)
  await d.ready('Around Rome')
  await d.guestKey('U', [primary, 'alt'])
  await expect(d.page.locator('.side-row.tab')).toHaveCount(2)
  await expectSource(d, url, 'Around Rome')
  d.page = main
  expect(JSON.stringify(await d.snapshot())).not.toContain(url)
  await d.restart()
  expect(JSON.stringify(await d.snapshot())).not.toContain(url)
})

test('a space in a pasted source query stays in the source address', async ({ desktop: d }) => {
  await d.skip()
  const url = d.url + '?q=two words'
  await d.open('view-source:' + url)
  await expectSource(d, new URL(url).href, 'A postcard from Rome')
})
