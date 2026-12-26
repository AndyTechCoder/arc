import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

async function ask(d: Desktop, message = 'Where to next?', initial = 'Roma') {
  await d.guest(`window.answer = false; setTimeout(() => {
    try { window.answer = window.prompt(${JSON.stringify(message)}, ${JSON.stringify(initial)}) }
    catch (e) { document.title = e.message }
  }, 50); void 0`)
}
test('a site prompt shows the actual origin, selects the default and returns only the approved text', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const dialog = p.getByRole('dialog', { name: new URL(d.url).origin + ' says' })
  await ask(d)
  await expect(dialog).toBeVisible()
  const input = dialog.getByRole('textbox', { name: 'Your response' })
  await expect(input).toHaveValue('Roma')
  await expect(input).toBeFocused()
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0, 4,
  ])
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await d.snap(info.outputPath('site-prompt.png'))
  await p.keyboard.type('Via del Corso')
  await p.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  expect(await d.guest('window.answer')).toBe('Via del Corso')
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
})

test('prompt cancellations, empty answers and the repeat control stay distinct across navigation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const dialog = p.locator('dialog.prompt')
  await ask(d, '<img alt="never rendered">', '')
  await expect(dialog.locator('p')).toHaveText('<img alt="never rendered">')
  await expect(dialog.locator('img')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'OK' }).click()
  expect(await d.guest('window.answer')).toBe('')
  await ask(d)
  const quiet = dialog.getByRole('checkbox')
  await quiet.check()
  await d.snap(info.outputPath('site-prompt-repeat.png'))
  await p.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await d.guest('window.answer')).toBe(null)
  expect(await d.guest("prompt('again')")).toBe(null)
  await d.guest('location.assign("/next"); void 0')
  await d.ready('Italian Gardens')
  await ask(d)
  await expect(dialog).toBeVisible()
  await expect(quiet).toHaveCount(0)
  await dialog.locator('.sheet-cancel').click()
  expect(await d.guest('window.answer')).toBe(null)
})

test('a top-level navigation cancels a prompt before committing the next document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const dialog = p.locator('dialog.prompt')
  await ask(d)
  await expect(dialog).toBeVisible()
  await p.keyboard.type('pending answer')
  await d.app.evaluate(({ webContents }, url) => {
    const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    void guest.loadURL(url + 'next')
  }, d.url)
  await expect(dialog).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await d.guest('typeof window.answer')).toBe('undefined')
})

test('CSP sandbox and inactive tabs cannot put a prompt over another site', async ({ desktop: d }) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin',
    })
    res.end('<!doctype html><title>A sandboxed page</title><body>Sandbox</body>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const guest = await d.app.evaluateHandle(
      ({ webContents }, url) => webContents.getAllWebContents().find((w) => w.getURL() === url)!,
      d.url,
    )
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/')
    await d.ready('A sandboxed page')
    expect(await d.guest('prompt("sandboxed")')).toBe(null)
    expect(await guest.evaluate((w) => w.executeJavaScript('prompt("background")'))).toBe(null)
    await expect(d.page.locator('dialog.prompt')).toHaveCount(0)
    await guest.dispose()
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('two synchronous questions in one page task cannot reuse a response', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = d.page.locator('dialog.prompt')
  await d.guest(`setTimeout(() => {
    const first = prompt('First question')
    const second = prompt('Second question')
    window.responseList = [first, second]
  }, 50); void 0`)
  await expect(dialog).toContainText('First question')
  const field = dialog.getByRole('textbox')
  const submit = dialog.getByRole('button', { name: 'OK' })
  // Visibility can precede the native window's acknowledgement. A
  // Return while the button is disabled must not answer a prompt.
  await expect(field).toBeFocused()
  await expect(submit).toBeEnabled()
  await d.page.keyboard.type('One')
  await expect(field).toHaveValue('One')
  await d.page.keyboard.press('Enter')
  await expect(dialog).toContainText('Second question')
  await expect(field).toBeFocused()
  await expect(submit).toBeEnabled()
  await expect(field).toHaveValue('')
  await expect(dialog.getByRole('checkbox')).not.toBeChecked()
  await d.page.keyboard.press('Escape')
  expect(await d.guest('window.responseList')).toEqual(['One', null])
})

test('an early inline question in an active document can complete before first paint', async ({
  desktop: d,
}) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin allow-modals',
    })
    res.end(
      '<!doctype html><title>Arriving</title><script>document.title=prompt("Which city?", "Madrid") || "No answer"</script><body>Sandbox</body>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/')
    const card = d.page.locator('dialog.prompt')
    await expect(card).toContainText('Which city?')
    await card.locator('.sheet-submit').click()
    await d.ready('Madrid')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
