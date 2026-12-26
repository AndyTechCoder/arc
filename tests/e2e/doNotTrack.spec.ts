import { createServer } from 'node:http'
import { test, expect, mod } from './browser'
import { addStudioProfile } from './studio'

test('Do Not Track asks first and follows the Profile through live requests, Incognito and restart', async ({
  desktop: d,
}, info) => {
  const requests = new Map<string, string>()
  const server = createServer((req, res) => {
    const value = String(req.headers.dnt ?? '')
    if (req.url === '/probe') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
      res.end(value)
    } else {
      requests.set(req.url ?? '', value)
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
      res.end('<title>Trailhead</title><textarea></textarea>')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing fixture')
    const url = 'http://127.0.0.1:' + address.port
    await d.skip()
    await addStudioProfile(d)
    const p = d.page
    await d.open(url + '/start')
    await d.ready('Trailhead')
    expect(requests.get('/start')).toBe('')
    await d.guest("document.querySelector('textarea').value = 'a note'")
    await d.open('arc://settings/privacy')
    const settings = p.locator('.web-settings')
    const toggle = settings.getByRole('switch', { name: /Do Not Track/ })
    const dialog = settings.getByRole('dialog', { name: 'Do Not Track' })
    const probe = "fetch('/probe').then(r=>r.text())"
    const background = (js: string) => d.guest(js, '.page-frame.sleep webview')
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await d.snap(info.outputPath('do-not-track.png'))
    await p.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(toggle).not.toBeChecked()
    expect(await background(probe)).toBe('')
    await toggle.click()
    await dialog.getByRole('button', { name: 'Confirm' }).click()
    await expect(toggle).toBeChecked()
    expect(await background(probe)).toBe('1')
    expect(await background("document.querySelector('textarea').value")).toBe('a note')
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(dialog).toHaveCount(0)
    expect(await background(probe)).toBe('')
    await toggle.click()
    await dialog.getByRole('button', { name: 'Confirm' }).click()
    await expect(toggle).toBeChecked()
    const next = d.app.waitForEvent('window')
    await p.keyboard.press(mod + '+Shift+n')
    const incognito = await next
    const bar = incognito.getByRole('combobox', { name: /Search or Enter URL/ })
    await bar.fill(url + '/private')
    await bar.press('Enter')
    await expect(incognito.locator('.side-row.tab.current')).toContainText('Trailhead')
    expect(requests.get('/private')).toBe('1')
    await incognito.close()
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await d.open(url + '/work')
    await d.ready('Trailhead')
    expect(requests.get('/work')).toBe('')
    expect(await d.guest(probe)).toBe('')
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await d.restart()
    await d.open(url + '/later')
    await d.ready('Trailhead')
    expect(requests.get('/later')).toBe('1')
    expect(await d.guest(probe)).toBe('1')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
