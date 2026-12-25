import { createServer } from 'node:http'
import { test, expect } from './browser'
import { addStudioProfile } from './studio'
import { pick } from './nativeMenu'

test('Preferred languages follow the Profile on new navigations and the next request of a live page', async ({
  desktop: d,
}, info) => {
  const headers: string[] = []
  const server = createServer((req, res) => {
    const value = req.headers['accept-language'] ?? ''
    if (req.url === '/probe') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
      res.end(value)
    } else {
      if (req.url !== '/favicon.ico') headers.push(value)
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
      res.end('<title>Languages</title><p>Choose your languages</p>')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing fixture')
    const url = 'http://127.0.0.1:' + address.port + '/'
    await d.skip()
    await addStudioProfile(d)
    const p = d.page
    await d.open(url)
    await d.ready('Languages')
    const request = () => d.guest("fetch('/probe').then(r=>r.text())")
    const initial = await request()
    expect(headers[0]).toBe(initial)
    await d.guest('window.formDraft = "still here"')
    await d.open('arc://settings/languages')
    const web = p.locator('.web-settings')
    const list = web.getByRole('list', { name: 'Preferred languages' })
    const rows = list.getByRole('listitem')
    await expect(rows).toHaveCount(1)
    const add = web.getByRole('button', { name: 'Add languages', exact: true })
    await add.click()
    const dialog = web.getByRole('dialog', { name: 'Add languages', exact: true })
    const search = dialog.getByLabel('Search languages')
    const submit = dialog.getByRole('button', { name: 'Add', exact: true })
    await expect(submit).toBeDisabled()
    await expect(search).toBeFocused()
    const frame = (await web.boundingBox())!
    const panel = (await dialog.boundingBox())!
    expect(Math.abs(panel.x + panel.width / 2 - frame.x - frame.width / 2)).toBeLessThan(1)
    expect(Math.abs(panel.y + panel.height / 2 - frame.y - frame.height / 2)).toBeLessThan(1)
    await p.getByLabel('Switch to Work', { exact: true }).click({ trial: true })
    await search.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await p.keyboard.press('Tab')
    await expect(search).toBeFocused()
    await search.fill('francais')
    await dialog.getByLabel('Add French (Canada)').check()
    await d.snap(info.outputPath('website-languages.png'))
    await search.fill('deutsch')
    await dialog.getByLabel('Add German (Switzerland)').check()
    await search.fill('not a language')
    await expect(dialog.getByRole('status')).toHaveText('No results found')
    await search.press('Escape')
    await expect(search).toHaveValue('')
    await submit.click()
    await expect(rows).toHaveCount(3)
    const french = list.getByLabel('More actions for French (Canada)')
    const german = list.getByLabel('More actions for German (Switzerland)')
    await pick(d, german, ['Move up'], false, 'left')
    await expect(rows.nth(1)).toContainText('2. German (Switzerland)')
    await pick(d, french, ['Move to the top'], false, 'left')
    await expect(rows.first()).toContainText('1. French (Canada)')
    await pick(d, rows.nth(1).getByRole('button'), ['Remove'], false, 'left')
    const order = async () => (await d.snapshot()).profiles[0].webLanguages
    await expect.poll(order).toEqual(['fr-CA', 'de-CH'])
    const background = (js: string) => d.guest(js, '.page-frame.sleep webview')
    expect(await background('window.formDraft')).toBe('still here')
    const first = 'fr-CA,fr;q=0.9,de-CH;q=0.8,de;q=0.7'
    expect(await background("fetch('/probe').then(r=>r.text())")).toBe(first)
    await pick(d, french, ['Move down'], false, 'left')
    await expect.poll(order).toEqual(['de-CH', 'fr-CA'])
    await d.snap(info.outputPath('language-order.png'))
    await add.click()
    await expect(dialog.getByLabel('Add French (Canada)')).toHaveCount(0)
    await search.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(add).toBeFocused()
    await d.open(url + 'fresh')
    await d.ready('Languages')
    const reordered = 'de-CH,de;q=0.9,fr-CA;q=0.8,fr;q=0.7'
    expect(headers.at(-1)).toBe(reordered)
    expect(await request()).toBe(reordered)
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await d.open(url + 'work')
    await d.ready('Languages')
    expect(await request()).toBe(initial)
    expect((await d.snapshot()).profiles[1].webLanguages).toBeUndefined()
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await d.restart()
    await d.open(url + 'later')
    await d.ready('Languages')
    expect(await request()).toBe(reordered)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
