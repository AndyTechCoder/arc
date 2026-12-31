import { test, expect, mod } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { primaryPalette } from '../../src/shared/colors'

test('measure New Tab selection on a narrow dark sidebar', async ({ desktop: d }, info) => {
  test.setTimeout(80000)
  const data = createWorkspace()
  data.settings.appearance = 'dark'
  data.settings.devLocalhost = false
  data.settings.animations = true
  data.settings.sidebarWidth = 164
  data.onboarded = true
  const space = data.spaces[0]
  space.name = 'Space'
  space.icon = ''
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    colors: ['#2f2f2f'],
    intensity: 1,
    palette: primaryPalette('#000000'),
  }
  data.profiles[0].dismissedFavorites = true
  data.items = {}
  space.pinned = []
  const spaceId = space.id
  const titles = [
    'Gmail: Secure, AI-Powered Email for Everyone | Google Workspace',
    'YouTube',
    'Gentle message to human - Claude',
    'GitHub · Change is constant. GitHub keeps you ahead. · GitHub · GitHub',
  ]
  for (const [idx, name] of titles.entries()) {
    const item = openTab(
      data,
      'https://' + ['mail', 'video', 'claude', 'github'][idx] + '.example/',
      { spaceId, zone: 'favorites' },
      name,
      false,
    )
    item.name = name
    item.sleeping = false
    item.lastActive = Date.now() - (idx + 1) * 5000
  }
  const main = openTab(data, d.url, { spaceId, zone: 'today' })
  main.name = 'Example Domain'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const profileId = space.profileId
  await p.evaluate(
    (profileId) =>
      window.arc.request('visit', {
        profileId,
        page: { url: 'https://youtube.com/c/thebrowsercompany', title: 'The Browser Company' },
        count: true,
        transition: 'typed',
      }),
    profileId,
  )
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await d.resizeSidebar(164)
  await d.guest(
    "document.documentElement.style.background='rgb(30,30,30)';document.body.replaceChildren();document.body.style.background='rgb(30,30,30)';true",
  )
  await p.mouse.move(90, 441)
  const s = await p.context().newCDPSession(p)
  try {
    await s.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 1024,
      height: 690,
      deviceScaleFactor: 2,
    })
    await p.waitForFunction(() => devicePixelRatio === 2)
    const row = p.locator('.sidebar .side-row.new-tab')
    const bar = p.locator('.command')
    const snap = async (name: string, height = 690) => {
      await p.evaluate(async () => {
        await document.fonts.ready
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
      })
      const shot = await s.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 1024, height, scale: 1 },
      })
      await writeFile(info.outputPath(name + '.png'), Buffer.from(shot.data, 'base64'))
    }
    await snap('bar-closed')
    await row.click()
    await expect(bar).toBeVisible()
    await expect(p.locator('.command-layer')).toHaveClass(/bar-dark/)
    await expect(p.locator('.command-input input')).toBeFocused()
    console.log('Labels', await p.locator('.command .result').allTextContents())
    console.log('Boxes', await bar.boundingBox(), await row.boundingBox())
    await snap('bar-open')
    await row.click()
    await expect(bar).toHaveCount(0)
    await snap('bar-return')
    await p.keyboard.press(mod + '+t')
    await expect(bar).toBeVisible()
    await s.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 1024,
      height: 691,
      deviceScaleFactor: 2,
    })
    await p.waitForFunction(() => innerHeight === 691)
    await snap('bar-odd', 691)
    const input = await p.evaluate(() => {
      const body = document.querySelector<HTMLElement>('.app')!
      const labels = [
        '.result.selected .result-main strong',
        '.result:not(.selected) .result-main strong',
        '.result:not(.selected) .result-trailing',
        '.command-input input',
      ]
      return labels.map((selector, i) => {
        const el = document.querySelector<HTMLElement>(selector)!
        const cs = getComputedStyle(el, i === 3 ? '::placeholder' : null)
        const box = el.getBoundingClientRect()
        return [
          cs.fontFamily,
          cs.fontSize,
          cs.fontWeight,
          cs.letterSpacing,
          cs.webkitTextStrokeWidth,
          cs.getPropertyValue('-webkit-font-smoothing'),
          cs.fontKerning,
          cs.fontOpticalSizing,
          cs.fontFeatureSettings,
          String(box.x),
          String(box.y),
        ]
      })
    })
    console.log('Command text', JSON.stringify(input))
    for (let page = 0; page <= 6; page++) {
      await p.evaluate(
        ({ page, input, titles }) => {
          document.getElementById('sample-sheet')?.remove()
          const sheet = document.createElement('main')
          sheet.id = 'sample-sheet'
          sheet.style.cssText =
            'position:fixed;inset:0;background:#171717;color:#d6d6d6;pointer-events:none;z-index:2147483647;'
          document.querySelector('.app')!.append(sheet)
          const text = [titles[0], titles[3], 'Switch to Tab', 'Search or Enter URL...']
          const offsets = [0, 432, 912]
          const widths = [432, 480, 112]
          const weights = [
            [500, 525, 550, 575, 600, 625, 650, 675, 700, 725],
            [425, 450, 475, 500, 525, 550, 575, 600, 625, 650],
            [400, 425, 450, 475, 500, 525, 550, 575, 600, 625],
            [400, 425, 450, 475, 500, 525, 550, 575, 600, 625],
          ]
          const intervals = [
            [-0.032, -0.027, -0.022, -0.017, -0.012, -0.007],
            [-0.027, -0.022, -0.017, -0.012, -0.007, -0.002],
            [-0.015, -0.01, -0.005, 0, 0.005, 0.01],
            [-0.024, -0.019, -0.014, -0.009, -0.004, 0.001],
          ]
          function paint(col: number, n: number, x: number, y: number, width: number) {
            const el = document.createElement('span')
            const stroke = n < 60 ? 0 : [0.13, 0.17, 0.13, 0.13][col]
            const weight = weights[col][Math.floor(n / 6) % 10]
            const spacing = intervals[col][n % 6]
            el.style.cssText =
              'position:absolute;display:flex;align-items:center;justify-content:' +
              (col === 2 ? 'flex-end' : 'flex-start') +
              ';height:28px;white-space:pre;overflow:hidden;text-align:left;font-family:' +
              input[col][0] +
              ';font-size:' +
              input[col][1] +
              ';font-weight:' +
              weight +
              ';letter-spacing:' +
              spacing +
              'em;color:' +
              ['#fff', '#d6d6d6', '#757575', '#a3a2a2'][col] +
              ';background:' +
              (col === 0 ? '#343434' : '#171717') +
              ';left:' +
              x +
              'px;top:' +
              y +
              'px;width:' +
              width +
              'px;-webkit-text-stroke-width:' +
              stroke +
              'px;-webkit-font-smoothing:' +
              input[col][5] +
              ';font-kerning:' +
              input[col][6] +
              ';font-optical-sizing:' +
              input[col][7] +
              ';font-feature-settings:' +
              input[col][8]
            el.textContent = text[col]
            sheet.append(el)
          }
          if (page === 6) {
            for (let n = 0; n < 120; n++) paint(3, n, (n % 5) * 204, Math.floor(n / 5) * 28, 204)
          } else
            for (let r = 0; r < 20; r++)
              for (let j = 0; j < 3; j++) paint(j, r + 20 * page, offsets[j], r * 32, widths[j])
        },
        { page, input, titles },
      )
      await snap('font-' + page, 691)
    }
    await p.evaluate(() => document.getElementById('sample-sheet')?.remove())
    await p.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
  } finally {
    await s.send('Emulation.clearDeviceMetricsOverride')
    await s.detach()
  }
})
