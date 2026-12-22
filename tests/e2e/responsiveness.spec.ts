import { test, expect, type Desktop } from './browser'

async function open(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const question = d.page.getByRole('dialog', { name: 'Page Unresponsive' })
  // Only substitute the hang detector. Exercise task ownership, the
  // actual sheet, and Chromium process exit/reload in our test Profile.
  const signal = (event: 'unresponsive' | 'responsive') =>
    d.app.evaluate(
      ({ webContents }, { id, event }) => {
        const guest: NodeJS.EventEmitter = webContents.fromId(id)!
        guest.emit(event)
      },
      { id, event },
    )
  return { question, signal, id }
}

test('Return waits for an unresponsive tab and recovery cancels a stale Exit Page', async ({
  desktop: d,
}, info) => {
  const { question, signal } = await open(d)
  const p = d.page
  await d.guest("document.querySelector('input').value = 'a live draft'")
  await signal('unresponsive')
  await signal('unresponsive')
  await expect(question).toBeVisible()
  await expect(question).toContainText('Hotel de Russie')
  await expect(question).toContainText(new URL(d.url).origin)
  await expect(question.getByRole('button', { name: 'Wait' })).toBeEnabled()
  await expect(question.getByRole('button', { name: 'Exit Page' })).toBeEnabled()
  await d.snap(info.outputPath('page-unresponsive.png'))
  await p.keyboard.press('Enter')
  await expect(question).toHaveCount(0)
  await signal('responsive')
  expect(await d.guest("document.querySelector('input').value")).toBe('a live draft')
  await signal('unresponsive')
  await expect(question).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await signal('responsive')
  await signal('unresponsive')
  await expect(question).toBeVisible()
  await signal('responsive')
  await expect(question).toHaveCount(0)
  expect(await d.guest("document.querySelector('input').value")).toBe('a live draft')
  await signal('unresponsive')
  await expect(question).toBeVisible()
  await d.guest("location.href='/next';true")
  await expect(question).toHaveCount(0)
  await d.ready('Italian Gardens')
})

test('Exit Page is explicit and ends only the selected hung renderer, keeping its Back stack', async ({
  desktop: d,
}) => {
  const { question, signal } = await open(d)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await signal('unresponsive')
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Exit Page' }).click()
  await expect(question).toHaveCount(0)
  const failure = d.page.locator('.page-frame.active .sad-tab')
  await expect(failure).toBeVisible()
  await failure.getByRole('button', { name: 'Reload' }).click()
  await d.ready('Italian Gardens')
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Hotel de Russie')
})

test('short stalls and inactive tabs cannot interrupt another page or its Command Bar', async ({
  desktop: d,
}) => {
  const { signal, question } = await open(d)
  await signal('unresponsive')
  await signal('responsive')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await signal('unresponsive')
  await d.page.locator('.side-row.new-tab').click()
  const field = d.page.locator('.command [role="combobox"]')
  await field.fill('stay here')
  // Beyond the brief-stall grace period.
  await d.page.waitForTimeout(1000)
  await expect(question).toHaveCount(0)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('stay here')
  await field.press('Escape')
  await signal('responsive')
  await d.ready('Italian Gardens')
})
