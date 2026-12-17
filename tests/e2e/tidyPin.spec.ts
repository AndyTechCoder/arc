import { test, expect, primary, type Desktop } from './browser'
import { optInMax } from './max'

async function setup(d: Desktop) {
  await d.skip()
  await optInMax(d, 'Tidy Tab Titles')
  const profile = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, profile) => {
    session.fromPartition('persist:arc-' + profile).protocol.handle('https', (req) => {
      const title = req.url.includes('apple.com')
        ? 'Foundation Models | Apple Developer Documentation'
        : 'Climate - BBC News'
      return new Response('<!doctype html><title>' + title + '</title><h1>' + title + '</h1>', {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  }, profile)
}

test('a pin keeps its page title and sweeps to a measured bookmark name after a second', async ({
  desktop: d,
}, info) => {
  await setup(d)
  const url = 'https://developer.apple.com/documentation/foundationmodels'
  const title = 'Foundation Models | Apple Developer Documentation'
  await d.open(url)
  await d.ready(title)
  const p = d.page
  const row = p.locator('.side-row.current')
  // A new Today tab may still be scaling into place. Test the layout
  // before the pin and the presented height after the arrival spring.
  await expect(row).toHaveCSS('height', '36px')
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toHaveAttribute('aria-label', title)
  const hint = row.getByText('Double-click to rename')
  await expect(hint).toBeVisible()
  await expect(row).toHaveAttribute('aria-label', 'Foundation Models')
  await expect(row.locator('.rename-sparks i')).toHaveCount(28)
  const sample = await row.evaluate((el) => {
    const layer = el.querySelector('.rename-pinned')!
    const measurements: Record<string, number> = {}
    for (const a of el.getAnimations({ subtree: true })) {
      if (a instanceof CSSAnimation && /^(name-|spark-)/.test(a.animationName)) {
        measurements[a.animationName] = Number(a.effect!.getTiming().duration)
        a.pause()
        a.currentTime = 120
      }
    }
    return { ms: measurements, width: layer.clientWidth }
  })
  expect(sample.ms['name-wipe']).toBeCloseTo((sample.width + 72) / 1.18, 1)
  expect(sample.ms['name-sparks']).toBe(550)
  expect(sample.ms['name-hint']).toBe(3720)
  await expect(row).toHaveCSS('height', '36px')
  expect((await row.boundingBox())?.height).toBe(36)
  await p.screenshot({ path: info.outputPath('rename-sweep.png') })
  await row.evaluate((el) => {
    for (const a of el.getAnimations({ subtree: true }))
      if (a instanceof CSSAnimation && /^(name-|spark-)/.test(a.animationName)) {
        a.currentTime = 850
        if (a.animationName === 'name-hint') a.play()
      }
  })
  await expect(row.locator('.rename-sparks')).toHaveCSS('visibility', 'hidden')
  await expect(hint).toHaveCSS('opacity', '0.58')
  await p.screenshot({ path: info.outputPath('rename-subtitle.png') })
  const data = await d.snapshot()
  expect(data.items[data.spaces[0].activeId!]).toMatchObject({
    name: 'Foundation Models',
    pages: [{ title, home: { title, url } }],
  })
  await expect(hint).toHaveCount(0)
  await expect(row.locator('.row-title')).toHaveText('Foundation Models')
  await row.dblclick()
  await expect(p.getByLabel('Tab name', { exact: true })).toHaveValue('Foundation Models')
})

test('unpinning, typing a name and reducing motion take precedence over a pending title sweep', async ({
  desktop: d,
}) => {
  await setup(d)
  const p = d.page
  const title = 'Climate - BBC News'
  const row = p.locator('.side-row.current')
  await d.open('https://bbc.com/news/climate')
  await d.ready(title)
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toBeVisible()
  await d.guestKey('D', [primary])
  await expect(p.locator('.today .side-row.current')).toBeVisible()
  await p.waitForTimeout(1150)
  await expect(row).toHaveAttribute('aria-label', title)
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toBeVisible()
  await p.evaluate(() => window.arc.request('command', { id: 'rename' }))
  const name = p.getByLabel('Tab name', { exact: true })
  await name.fill('Read later')
  await name.press('Enter')
  await p.waitForTimeout(1150)
  await expect(row).toHaveAttribute('aria-label', 'Read later')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.open('https://bbc.com/news/green')
  await d.ready(title)
  await d.guestKey('D', [primary])
  await expect(row).toHaveAttribute('aria-label', 'Climate News')
  await expect(p.locator('.rename-sparks')).toHaveCount(0)
})
