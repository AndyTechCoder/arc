import { expect, test } from './browser'
test('Memory Saver keeps the editor document live, then Auto-Archive removes stale Today tabs on the Profile timer', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, profileId) => {
    const ses = session.fromPartition('persist:arc-' + profileId)
    ses.protocol.handle(
      'https',
      (request) =>
        new Response(
          '<!doctype html><title>' +
            new URL(request.url).hostname +
            '</title><p>Test a live document</p>',
          { headers: { 'content-type': 'text/html' } },
        ),
    )
  }, id)
  // Install the renderer clock before the minute task is registered. Page
  // documents remain on their own clocks and keep Chromium state in memory.
  await main.clock.install({ time: Date.now() })
  await main.reload()
  await expect(main.locator('.side-row.current')).toHaveCount(1)
  await d.open('https://www.notion.so/workspace')
  await d.ready('www.notion.so')
  await d.guest("window.draftMarker='still live'")
  await d.open('https://www.example.org/plain')
  await d.ready('www.example.org')
  await d.open('https://other.example/current')
  await d.ready('other.example')
  const all = main.locator('webview')
  await expect(all).toHaveCount(3)
  await main.clock.fastForward(29 * 60000)
  await expect(all).toHaveCount(3)
  await main.clock.fastForward(2 * 60000)
  await expect(all).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(3)
  const notion = main.locator('.side-row.tab').filter({ hasText: 'www.notion.so' })
  await notion.click()
  await d.ready('www.notion.so')
  expect(await d.guest('window.draftMarker')).toBe('still live')
  await main.locator('.side-row.tab').filter({ hasText: 'other.example' }).click()
  await main.clock.fastForward(12 * 3600000 + 60000)
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(1)
  await expect(notion).toHaveCount(0)
  await expect(main.locator('.side-row.current')).toContainText('other.example')
  expect((await d.snapshot()).archive.filter((e) => e.reason === 'auto')).toHaveLength(2)
})
