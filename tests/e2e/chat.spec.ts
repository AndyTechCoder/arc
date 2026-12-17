import { test, expect, mod, type Desktop, primary } from './browser'
import { applicationAction } from './nativeMenu'

async function optIn(d: Desktop, snap?: string) {
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await next
  await settings.getByRole('tab', { name: 'Max' }).click()
  const toggle = settings.getByRole('switch', { name: 'ChatGPT in the Command Bar' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await d.snapshot()).settings.chatGPT).toBe(true)
  if (snap) await settings.screenshot({ path: snap, animations: 'disabled' })
  await settings.close()
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.focus())
  await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
  await win.dispose()
}

test('Option-Command-G is opt-in and matches the 766 by 64 ChatGPT composer before sending an encoded message', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const shortcut = mod + '+Alt+g'
  await p.keyboard.press(shortcut)
  await expect(p.locator('.command input')).toHaveAttribute('placeholder', 'Search or Enter URL…')
  await p.keyboard.press('Escape')
  await optIn(d, info.outputPath('chat-setting.png'))
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const messages: string[] = []
    Object.assign(globalThis, { messages })
    ses.protocol.handle('https', (req) => {
      messages.push(req.url)
      return new Response('<!doctype html><title>Chat fixture</title><body>Local response</body>', {
        headers: { 'content-type': 'text/html' },
      })
    })
  }, id)
  const messages = () => d.app.evaluate(() => (globalThis as unknown as { messages: string[] }).messages)
  await applicationAction(d, 'dark')
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await p.keyboard.press(shortcut)
  const panel = p.locator('.command')
  const field = p.getByRole('combobox', { name: 'Send a Message…' })
  await expect(field).toBeFocused()
  await expect(panel.getByRole('option')).toHaveCount(0)
  const scope = panel.getByRole('button', { name: 'Leave ChatGPT' })
  await expect(scope).toHaveCSS('background-color', 'rgb(100, 171, 156)')
  // Isolate the sampled blue backdrop from the white Getting Started page.
  const surface = await p.addStyleTag({ content: '.command-layer{background: #7992b8}' })
  await d.snap(info.outputPath('chat-composer.png'))
  await surface.evaluate((e) => e.parentNode?.removeChild(e))
  const frame = (await panel.boundingBox())!
  expect(frame).toMatchObject({ width: 766, height: 64 })
  expect(await scope.boundingBox()).toMatchObject({
    x: frame.x + 54,
    y: frame.y + 20,
    width: 76,
    height: 24,
  })
  expect((await field.boundingBox())!.x - frame.x).toBe(140)
  const query = 'Where are Siena & Rome? #1 🌱'
  await field.fill(query)
  await expect(panel.getByRole('option')).toHaveText(query)
  await expect(panel.getByRole('option')).toHaveCSS('background-color', 'rgb(100, 171, 156)')
  await d.snap(info.outputPath('chat-composer-typed.png'))
  expect(await messages()).toEqual([])
  await field.press('Enter')
  await d.ready('Chat fixture')
  expect((await messages()).filter((s) => s.includes('?q='))).toEqual([
    'https://chatgpt.com/?q=' + encodeURIComponent(query),
  ])
  await d.guestKey('G', [primary, 'alt'])
  await expect(field).toBeFocused()
  await field.press('Backspace')
  await expect(panel.locator('.scope')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})

test('ChatGPT aliases, Tab, Backspace and the Ask row keep ordinary search first', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await optIn(d)
  await d.restart()
  const page = d.page
  await page.keyboard.press(mod + '+t')
  const panel = page.locator('.command')
  const field = panel.locator('input')
  for (const text of ['chatg', 'ChatGPT', 'gpt']) {
    await field.fill(text)
    await expect(panel.locator('.site-hint')).toHaveText(/Ask ChatGPT/)
    await field.press('Tab')
    await expect(field).toHaveValue('')
    await expect(panel.locator('.scope')).toHaveText('ChatGPT')
    await field.press('Backspace')
    await expect(field).toHaveValue(text)
  }
  await field.fill('how far is Rome from Florence?')
  const ask = panel.getByRole('option').filter({ hasText: 'Ask ChatGPT' })
  await expect(ask).toHaveCount(1)
  await expect(ask).toHaveAttribute('aria-selected', 'false')
  await expect(ask.locator('.result-arrow')).toBeVisible()
  await expect(panel.locator('.result.selected')).toHaveText('how far is Rome from Florence?')
  await d.snap(info.outputPath('chat-suggestion.png'))
  await field.fill('https://example.org/')
  await expect(ask).toHaveCount(0)
})
