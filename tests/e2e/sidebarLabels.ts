import type { Page, TestInfo } from '@playwright/test'

// Optional 1x Mac measurement sheets. Each sample occupies a 263 × 24 pt
// box. Across the columns vary tracking. Down the rows vary stem weight.
// Derive the origins and typography from the live controls so that a
// future change to a sidebar inset also appears in the comparison.
export async function sampleSidebarLabels(page: Page, info: TestInfo) {
  const sources = [
    { name: 'notice', selector: '.build-message', start: 360, step: 5, gap: -0.015 },
    { name: 'space', selector: '.space-name', start: 545, step: 5, gap: -0.02 },
    { name: 'new', selector: '.new-tab-label', start: 390, step: 5, gap: -0.02 },
    { name: 'title', selector: '.pinned .side-row.tab .row-title', start: 350, step: 5, gap: -0.01 },
  ]
  if (process.env.ARC_DETAIL_SAMPLES === '1') {
    await sampleFallback(page, info)
    await sampleRowPairs(page, info)
    await sampleAddress(page, info)
    await sampleNotice(page, info)
  }
  for (const source of sources) {
    await page.evaluate(({ selector, name, start, step, gap }) => {
      const current = document.querySelector<HTMLElement>('.sidebar ' + selector)!
      const style = getComputedStyle(current)
      const centered = name === 'notice'
      const x = current.getBoundingClientRect().x + parseFloat(style.paddingLeft)
      const grid = document.createElement('div')
      grid.id = 'sidebar-samples'
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(4,263px);grid-auto-rows:24px;align-content:start'
      grid.style.background = centered ? '#58565e' : '#464646'
      for (let i = 0; i < 100; i++) {
        const sample = document.createElement('div')
        sample.textContent = current.textContent
        sample.style.cssText = 'height:24px;line-height:24px;white-space:nowrap;overflow:hidden'
        sample.style.color = style.color
        sample.style.fontFamily = style.fontFamily
        sample.style.fontSize = style.fontSize
        sample.style.fontWeight = String(start + Math.floor(i / 4) * step)
        sample.style.letterSpacing = gap + (i % 4) * 0.005 + 'em'
        sample.style.setProperty(
          '-webkit-font-smoothing',
          style.getPropertyValue('-webkit-font-smoothing'),
        )
        sample.style.webkitTextStrokeWidth = style.webkitTextStrokeWidth
        if (centered) sample.style.textAlign = 'center'
        else sample.style.paddingLeft = x + 'px'
        grid.appendChild(sample)
      }
      document.body.appendChild(grid)
    }, source)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-types-' + source.name + '.png'),
        clip: { x: 0, y: 0, width: 1052, height: 600 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('sidebar-samples')?.remove())
    }
  }
}

// Preserve the exact grid centering of the live button. On a 1× panel
// even a fractional text advance can move a whole stem to the next pixel.
async function sampleNotice(page: Page, info: TestInfo) {
  for (let sheet = 0; sheet < 15; sheet++) {
    await page.evaluate((sheet) => {
      const current = document.querySelector<HTMLElement>('.sidebar .build-message')!
      const style = getComputedStyle(current)
      const grid = document.createElement('div')
      grid.id = 'notice-samples'
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(4,263px);grid-auto-rows:24px;align-content:start;background:#58565e'
      for (let i = 0; i < 100; i++) {
        const sample = current.cloneNode(true) as HTMLElement
        sample.style.fontFamily = style.fontFamily
        sample.style.fontSize = style.fontSize
        sample.style.lineHeight = style.lineHeight
        sample.style.setProperty(
          '-webkit-font-smoothing',
          style.getPropertyValue('-webkit-font-smoothing'),
        )
        sample.style.color = 'white'
        sample.style.fontWeight = String(420 + 5 * Math.floor(i / 10))
        sample.style.letterSpacing = ((i % 10) - 9) * 0.001 + 'em'
        sample.style.wordSpacing = (Math.floor(sheet / 3) - 2) * 0.2 + 'px'
        const shift = ((sheet % 3) - 1) * 0.5
        sample.style.paddingLeft = 8 + shift + 'px'
        sample.style.paddingRight = 8 - shift + 'px'
        grid.appendChild(sample)
      }
      document.body.append(grid)
    }, sheet)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-notice-' + sheet + '.png'),
        clip: { x: 0, y: 0, width: 1052, height: 600 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('notice-samples')?.remove())
    }
  }
}

// Use the reference frame's displayed host without making a network
// request. Keep the actual flex alignment, padding and font smoothing.
async function sampleAddress(page: Page, info: TestInfo) {
  for (let sheet = 0; sheet < 9; sheet++) {
    await page.evaluate((sheet) => {
      const current = document.querySelector<HTMLElement>('.sidebar .address-body')!
      const style = getComputedStyle(current)
      const inset = current.getBoundingClientRect().x + parseFloat(style.paddingLeft)
      const grid = document.createElement('div')
      grid.id = 'address-samples'
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(8,136px);grid-auto-rows:24px;align-content:start;background:#585858'
      for (let i = 0; i < 200; i++) {
        const sample = current.cloneNode(true) as HTMLElement
        sample.querySelector('span')!.textContent = 'crabrowser.app'
        sample.style.fontFamily = style.fontFamily
        sample.style.fontSize = style.fontSize
        sample.style.setProperty(
          '-webkit-font-smoothing',
          style.getPropertyValue('-webkit-font-smoothing'),
        )
        sample.style.color = style.color
        sample.style.fontWeight = String(420 + Math.floor(i / 8) * 10)
        sample.style.letterSpacing = -0.034 + ((sheet % 3) * 8 + (i % 8)) * 0.002 + 'em'
        sample.style.paddingLeft = inset + (Math.floor(sheet / 3) - 1) * 0.5 + 'px'
        grid.appendChild(sample)
      }
      document.body.append(grid)
    }, sheet)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-address-' + sheet + '.png'),
        clip: { x: 0, y: 0, width: 1088, height: 600 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('address-samples')?.remove())
    }
  }
}

// Compare each weight against both a short title and an ellipsized one.
// Keep the original text boxes and the fractional origin of the Space
// button. Rounding just the origin can move a whole word by a pixel.
async function sampleRowPairs(page: Page, info: TestInfo) {
  for (let sheet = 0; sheet < 15; sheet++) {
    await page.evaluate((sheet) => {
      const grid = document.createElement('div')
      grid.id = 'sidebar-row-pairs'
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(5,216px);grid-auto-rows:60px;align-content:start;background:#474747'
      const rows = [
        ['.pinned .side-row.tab .row-title', 350, 0, 0, -40],
        ['.side-row.tab.current .row-title', 350, 0, 20, -40],
        ['.space-name', 580, -0.02, 40, 0],
        ['.new-tab-label', 395, -0.005, 40, 64],
      ] as const
      const labels = rows.map(([selector, start, gap, top, dx]) => {
        const node = document.querySelector<HTMLElement>('.sidebar ' + selector)!
        const box = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        const element = document.createElement('span')
        element.className = 'truncate'
        element.style.cssText = 'position:absolute;height:20px;line-height:20px;text-align:left'
        element.style.left = box.x + dx + ((sheet % 3) - 1) * 0.25 + 'px'
        element.style.top = top + 'px'
        element.style.width = top === 40 ? '96px' : box.width + 'px'
        for (const key of [
          'color',
          'padding-left',
          'padding-right',
          'font-family',
          'font-size',
          '-webkit-text-stroke-width',
          '-webkit-font-smoothing',
        ])
          element.style.setProperty(key, style.getPropertyValue(key))
        element.style.wordSpacing = (Math.floor(sheet / 3) - 2) * 0.25 + 'px'
        element.textContent = node.textContent
        return { element, start, gap }
      })
      for (let i = 0; i < 60; i++) {
        const sample = document.createElement('div')
        sample.style.position = 'relative'
        sample.style.background = 'linear-gradient(#474747 20px,#6a6a6a 20px 40px,#474747 40px)'
        for (const { element, start, gap } of labels) {
          const clone = element.cloneNode(true) as HTMLElement
          clone.style.fontWeight = String(start + Math.floor(i / 6) * 5)
          clone.style.letterSpacing = gap + ((i % 6) - 3) * 0.0015 + 'em'
          sample.appendChild(clone)
        }
        grid.appendChild(sample)
      }
      document.body.append(grid)
    }, sheet)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-pairs-' + sheet + '.png'),
        clip: { x: 0, y: 0, width: 1080, height: 720 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('sidebar-row-pairs')?.remove())
    }
  }
}

// Sample the same five labels and physical origins on a 2× desktop.
// Keep each label's fractional left inset, line height and stroke width.
export async function sampleRetinaRows(
  page: Page,
  session: import('playwright').CDPSession,
  info: TestInfo,
) {
  const sources = [
    ['space', '.space-name', 0, 595],
    ['new', '.new-tab-label', 0, 420],
    ['short', '.side-row.folder .row-title', 0, 605],
    ['long', '.side-row.folder .row-title', 2, 605],
    ['title', '.side-row.tab.current .row-title', 0, 375],
  ] as const
  for (const [name, selector, index, start] of sources) {
    await page.evaluate(
      ({ selector, index, start }) => {
        const source = document.querySelectorAll<HTMLElement>('.sidebar ' + selector)[index]
        const style = getComputedStyle(source)
        const box = source.getBoundingClientRect()
        const origin = box.x + parseFloat(style.paddingLeft) - 40
        const grid = document.createElement('div')
        grid.id = 'sidebar-retina-samples'
        grid.style.cssText =
          'position:fixed;inset:0;pointer-events:none;z-index:10000;background:#0f0f1d'
        const item = document.createElement('div')
        item.style.cssText =
          'position:absolute;width:148px;height:24px;line-height:24px;white-space:nowrap;overflow:hidden;text-align:left'
        for (const field of [
          'font-family',
          'font-size',
          'color',
          '-webkit-font-smoothing',
          '-webkit-text-stroke-width',
        ]) {
          item.style.setProperty(field, style.getPropertyValue(field))
        }
        item.textContent = source.textContent
        // Keep a grid within a single 640-pixel high capture tile. Some
        // headless macOS displays repeat the first tile below that limit.
        for (let i = 0; i < 13 * 6; i++) {
          const span = item.cloneNode(true) as HTMLElement
          span.style.left = 160 * (i % 6) + origin + 'px'
          span.style.top = 24 * Math.floor(i / 6) + 'px'
          span.style.fontWeight = String(start + Math.floor(i / 6) * 5)
          span.style.letterSpacing = -0.02 + 0.005 * (i % 6) + 'em'
          grid.append(span)
        }
        document.body.append(grid)
      },
      { selector, index, start },
    )
    try {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 960, height: 312, scale: 1 },
      })
      const { writeFile } = await import('node:fs/promises')
      await writeFile(info.outputPath('retina-' + name + '.png'), Buffer.from(data, 'base64'))
    } finally {
      await page.evaluate(() => document.querySelector('#sidebar-retina-samples')?.remove())
    }
  }
}

// A 20 × 20 pt cell gives each 14 pt square three points of clearance.
// Adjacent cells compare group opacity with an equivalent fill. The radius
// increases across the columns. Each five-row group varies the curve.
async function sampleFallback(page: Page, info: TestInfo) {
  await page.evaluate(() => {
    const sheet = document.createElement('div')
    sheet.id = 'fallback-samples'
    sheet.style.cssText =
      'position:fixed;left:0;top:0;width:600px;height:600px;z-index:10000;pointer-events:none;background:#484848;display:grid;grid-template-columns:repeat(30,20px);grid-auto-rows:20px;place-items:center'
    for (let i = 0; i < 900; i++) {
      const square = document.createElement('span')
      const a = [0.251, 0.258, 0.263, 0.267, 0.271, 0.275][Math.floor(i / 150)]
      const curve = 1 + (Math.floor(i / 30) % 5) * 0.125
      const radius = 3 + (Math.floor(i / 2) % 15) / 7
      const paint = i % 2 ? 'background:rgb(255 255 255 / ' + a + ')' : 'background:white;opacity:' + a
      square.style.cssText =
        'width:14px;height:14px;border-radius:' +
        radius +
        'px;corner-shape:superellipse(' +
        curve +
        ');' +
        paint
      sheet.appendChild(square)
    }
    document.body.appendChild(sheet)
  })
  try {
    await page.screenshot({
      path: info.outputPath('sidebar-fallback.png'),
      clip: { x: 0, y: 0, width: 600, height: 600 },
    })
  } finally {
    await page.evaluate(() => document.getElementById('fallback-samples')?.remove())
  }
}

// Compare the ends of the same clipped title. A one-pixel difference in
// the last letter can come from the weight, the tracking or a word space.
export async function sampleSplitLabels(page: Page, info: TestInfo) {
  for (let sheet = 0; sheet < 5; sheet++) {
    await page.evaluate((sheet) => {
      const row = Array.from(document.querySelectorAll('.today .split-tab:not(.current)')).find(
        (node) => node.querySelectorAll('.pane-chip').length === 2,
      )!
      const title = row.querySelector<HTMLElement>('.pane-chip .truncate')!
      const style = getComputedStyle(title)
      const width = title.getBoundingClientRect().width
      const grid = document.createElement('div')
      grid.id = 'split-samples'
      grid.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:10000;background:#39393e'
      for (let i = 0; i < 300; i++) {
        const span = document.createElement('span')
        span.className = 'truncate'
        span.style.cssText = 'position:absolute;line-height:20px;height:20px;text-align:left'
        for (const key of ['color', 'font-family', 'font-size', '-webkit-font-smoothing'])
          span.style.setProperty(key, style.getPropertyValue(key))
        span.style.left = 4 + 90 * (i % 10) + 'px'
        span.style.top = 20 * Math.floor(i / 10) + 'px'
        span.style.width = width + 'px'
        span.style.fontWeight = String(365 + Math.floor(i / 15) * 5)
        span.style.letterSpacing = ((i % 15) - 7) / 64 + 'px'
        span.style.wordSpacing = (sheet - 2) * 0.25 + 'px'
        span.textContent = title.textContent
        grid.append(span)
      }
      document.body.append(grid)
    }, sheet)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-split-labels-' + sheet + '.png'),
        clip: { x: 0, y: 0, width: 900, height: 600 },
        scale: 'css',
      })
    } finally {
      await page.evaluate(() => document.getElementById('split-samples')?.remove())
    }
  }
}
