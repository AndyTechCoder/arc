import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { expect, test } from './browser'

test('the narrow sidebar holds its row pitch and replaces a Peek badge with the close target at both scales', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.animations = false
  space.name = 'Space 1'
  space.icon = 'symbol:planet'
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    colors: ['#0f0f1d'],
    intensity: 1,
    palette: { shadedDark: '#1f2aff', shaded: '#4c57ff', midTone: '#8389ff', tintedLight: '#ecedff' },
  }
  const spaceId = space.id
  delete data.items[space.pinned.shift()!]
  for (const url of ['https://www.youtube.com/', 'https://mail.google.com/']) {
    const tab = openTab(data, url, { spaceId, zone: 'favorites' }, '', false)
    tab.sleeping = true
  }
  const tab = openTab(data, d.url, { spaceId, zone: 'today' })
  tab.name = 'Example Domain'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const grip = (await p.getByRole('separator', { name: 'Resize Sidebar' }).boundingBox())!
  const start = grip.x + grip.width / 2
  const sidebarWidth = () => p.locator('.sidebar').evaluate((s) => s.clientWidth)
  const width = await sidebarWidth()
  await p.mouse.move(start, 180)
  await p.mouse.down()
  await p.mouse.move(start + 163 - width, 180, { steps: 7 })
  await p.mouse.up()
  await expect.poll(sidebarWidth).toBe(164)
  await p.mouse.move(600, 300)
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const session = await p.context().newCDPSession(p)
  const row = p.locator('.side-row.tab.current')
  const badge = row.locator('.peek-badge')
  const boxes = () =>
    p.evaluate(() =>
      Object.fromEntries(
        [
          '.sidebar .address',
          '.favorite',
          '.favorite-slot + .favorite-slot .favorite',
          '.space-heading',
          '.side-row.folder',
          '.rule',
          '.new-tab',
          '.side-row.current',
          '.side-row.current .row-title',
          '.peek-badge',
        ].map((key) => {
          const { x, y, width, height } = document.querySelector(key)!.getBoundingClientRect()
          return [key, [x, y, width, height]]
        }),
      ),
    )
  try {
    for (const scale of [1, 2]) {
      // A density-only CDP update can leave previously matched CSS media
      // queries cached. Cross the resolution boundary during a resize.
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1023,
        height: 639,
        deviceScaleFactor: scale,
      })
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1024,
        height: 640,
        deviceScaleFactor: scale,
      })
      await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(scale)
      await p.mouse.move(600, 300)
      await expect(badge).toBeVisible()
      const saved = await boxes()
      await expect(p.locator('.folder-glyph svg').first()).toHaveCSS(
        'stroke-width',
        scale === 1 ? '1px' : '1.5px',
      )
      const art = await p.locator('.favorite-icon [data-tray-icon]').evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return [node.getAttribute('data-tray-icon'), x + width / 2, y + height / 2, width, height]
        }),
      )
      const centerY = scale === 1 ? 113 : 113.5
      expect(art).toEqual([
        ['youtube', 43, centerY, 20, 14],
        ['gmail', 121, centerY, 14.5, 11],
      ])
      const { data: png } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 164, height: 350, scale: 1 },
      })
      await writeFile(info.outputPath('narrow-' + scale + 'x.png'), Buffer.from(png, 'base64'))
      expect(saved).toEqual({
        '.sidebar .address': [8, 46, 148, 36],
        '.favorite': [8, 90, 70, 47],
        '.favorite-slot + .favorite-slot .favorite': [86, 90, 70, 47],
        '.space-heading': [8, 145, 148, 36],
        '.side-row.folder': [8, 186, 148, 36],
        '.rule': [18, 222, 128, 22],
        '.new-tab': [8, 244, 148, 36],
        '.side-row.current': [8, 285, 148, 36],
        '.side-row.current .row-title': [44, 293, 80, 20],
        '.peek-badge': [126, 291, 24, 24],
      })
      const tint = await p.locator('.new-tab').evaluate((e) => getComputedStyle(e).color)
      await expect(p.locator('.space-heading')).toHaveCSS('color', tint)
      await expect(p.locator('.new-tab .row-icon')).toHaveCSS('color', tint)
      await row.hover()
      const close = row.locator('.row-close')
      await expect(close).toBeVisible()
      await expect(badge).toBeHidden()
      expect(await close.boundingBox()).toMatchObject({ x: 126, width: 24, height: 24 })
      await p.mouse.move(600, 300)
      await expect(badge).toBeVisible()
      await expect.poll(boxes).toEqual(saved)
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
  await p.getByLabel('Close Peek').click()
  await d.ready('Hotel de Russie')
  await expect(row).toHaveText(/Example Domain/)
  await expect(badge).toHaveCount(0)
})

test('Favorite artwork honors the chosen page, custom icons and exact site names', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.appearance = 'dark'
  space.theme = { ...emptyTheme, appearance: 'dark', colors: ['#0f0f1d'], intensity: 1 }
  const urls = [
    'mail.google.com/mail',
    'www.youtube.com/watch',
    'open.spotify.com/',
    'x.com/home',
    'web.whatsapp.com/',
    'www.nytimes.com/games/wordle/index.html',
    'www.nytimes.com/',
    'mail.google.com.test/',
    'www.youtube.com/user',
  ]
  for (const name of urls) {
    const tab = openTab(data, 'https://' + name, { spaceId: space.id, zone: 'favorites' }, '', false)
    tab.sleeping = true
    if (name.endsWith('/user')) tab.icon = '🍭'
  }
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const tiles = d.page.locator('.favorite')
  await expect(tiles).toHaveCount(9)
  const art = await tiles.evaluateAll((nodes) =>
    nodes.map((n) => n.querySelector('[data-tray-icon]')?.getAttribute('data-tray-icon') ?? null),
  )
  expect(art).toEqual(['gmail', 'youtube', 'spotify', 'x', 'whatsapp', 'wordle', null, null, null])
  await expect(tiles.nth(8).locator('.item-emoji')).toHaveText('🍭')
  await expect(tiles.nth(8).locator('.item-emoji')).toHaveCSS('width', '16px')
  await expect(tiles.locator('.favicon-placeholder')).toHaveCount(2)
  await d.page.mouse.move(600, 300)
  await d.snap(info.outputPath('favorite-artwork.png'))
})
