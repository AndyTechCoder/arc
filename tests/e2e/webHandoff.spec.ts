import { test, expect } from './browser'
import { buildFixture } from './macFixture'
import { addStudioProfile } from './studio'

const browsing = 'NSUserActivityTypeBrowsingWeb'
test('web Handoff uses the external link route and ignores private activity fields', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const incoming = d.url + 'next#postcard'
  await d.page.evaluate(async (pattern) => {
    const { revision, data } = await window.arc.request('bootstrap', undefined)
    const value = [{ id: 'travel', match: 'equals', pattern, target: data.spaces[1].id }]
    return window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'routes'], value }])
  }, incoming)
  await d.restart()
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.guest("document.cookie='onlyInFirst=1';true")
  const before = (await d.snapshot()).spaces[0]
  const accepted = await d.app.evaluate(
    ({ app }, { path, incoming, browsing }) => {
      if (path) {
        const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
        return fixture.webActivity(incoming)
      }
      let count = 0
      const event = {
        preventDefault() {
          count++
        },
      }
      app.emit('will-continue-activity', event, browsing)
      app.emit(
        'continue-activity',
        event,
        browsing,
        { webpageURL: 'file:///ignored' },
        { webpageURL: incoming },
      )
      return count === 2
    },
    { path: process.platform === 'darwin' ? buildFixture(d) : '', incoming, browsing },
  )
  expect(accepted).toBe(true)
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  expect(await d.guest('location.href')).toBe(incoming)
  expect(await d.guest('document.cookie')).not.toContain('onlyInFirst')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual(before.today)
  expect(after.spaces[0].activeId).toBe(before.activeId)
})

test('web Handoff ignores custom activities and refuses non-web, missing and credentialed addresses', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  const windows = () =>
    d.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .map((w) => w.id)
        .sort(),
    )
  const open = await windows()
  const before = (await d.snapshot()).spaces.map((s) => s.today)
  const result = await d.app.evaluate(
    ({ app }, { browsing, url }) => {
      let count = 0
      const event = {
        preventDefault() {
          count++
        },
      }
      app.emit('will-continue-activity', event, 'example.app.custom')
      app.emit('continue-activity', event, 'example.app.custom', {}, { webpageURL: url })
      for (const webpageURL of [
        undefined,
        '',
        'file:///no',
        'arc://settings',
        'mailto:a@example.com',
        'https://name:password@example.com/',
      ]) {
        app.emit('continue-activity', event, browsing, { webpageURL: url }, { webpageURL })
      }
      return count
    },
    { browsing, url: d.url + 'next' },
  )
  expect(result).toBe(0)
  expect(await windows()).toEqual(open)
  expect((await d.snapshot()).spaces.map((s) => s.today)).toEqual(before)
  expect(await d.guest('location.href')).toBe(d.url)
})
