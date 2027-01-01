import type { Locator } from 'playwright'
import { test, expect, primary, type Desktop } from './browser'

// Use the running browser's actual CSS variables. Each of the three bands
// has a continuous row above its circular control, as in corner-samples.swift.
test('sidebar and Library curves render with their calibrated continuous corners', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const [address, button, pane] = await p.evaluate(() => {
    const geometry = (target: string) => {
      const style = getComputedStyle(document.querySelector(target)!)
      return {
        shape: style.getPropertyValue('corner-top-left-shape'),
        radius: parseFloat(style.borderTopLeftRadius),
      }
    }
    return [geometry('.address'), geometry('.sidebar .window-header .icon-btn'), geometry('.side-row')]
  })
  expect(address).toEqual(pane)
  expect(address.radius).toBeCloseTo(12 * 1.362, 2)
  expect(button.radius).toBeCloseTo(6 * 1.362, 2)
  expect(address.shape).toBe('superellipse(1.545)')
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.locator('.library-tools label')).toHaveCSS('corner-top-left-shape', address.shape)
  // The target is a shell-only overlay, so it is safe to crop the
  // compositor directly. The normal page stays behind the Library here.
  await p.evaluate(() => {
    const sheet = document.createElement('dialog')
    sheet.id = 'corner-comparison'
    sheet.style.cssText =
      'position:fixed;inset:14px auto auto 180px;margin:0;width:663px;height:612px;padding:0;border:0;background:black;color:white;border-radius:0;overflow:hidden;max-height:none;max-width:none;'
    let top = 0
    for (const scale of [1, 2, 3])
      for (const continuous of [true, false]) {
        let x = 4
        for (const [width, height, radius] of [
          [62, 36, 12],
          [47, 47, 12],
          [28, 28, 6],
          [36, 36, 12],
          [24, 24, 6],
        ]) {
          const tile = document.createElement('i')
          tile.style.cssText = 'position:absolute;background:white;'
          Object.assign(tile.style, {
            left: x * scale + 'px',
            top: top + 2 * scale + 'px',
            width: width * scale + 'px',
            height: height * scale + 'px',
            borderRadius: continuous
              ? 'calc(' + scale + ' * var(--curve-' + radius + '))'
              : radius * scale + 'px',
          })
          if (continuous) tile.style.setProperty('corner-shape', 'var(--continuous)')
          sheet.append(tile)
          x += width + 4
        }
        top += 51 * scale
      }
    document.body.append(sheet)
    sheet.showModal()
  })
  const sheet = p.locator('#corner-comparison')
  expect(await sheet.boundingBox()).toMatchObject({ width: 663, height: 612 })
  await sheet.screenshot({ path: info.outputPath('browser-corners.png'), scale: 'css' })
})

test('the address and selected row each paint one continuous edge behind their controls', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.mouse.move(600, 280)
  // Use the real controls, with high contrast to isolate coverage. A
  // second clip through the old radius darkens the edge considerably.
  await p.addStyleTag({
    content: `
    .app .sidebar {
      background: black !important;
      --active-shadow: none;
      --active-fill: white;
      --tile-fill: white;
    }
    /* The localhost developer stripes cover the first two points. */
    .app .sidebar .developer-outline { visibility: hidden; }
  `,
  })
  const address = p.locator('.address').first()
  const tab = p.locator('.side-row.tab.current').first()
  await expect(tab).toBeVisible()
  await checkEdges(
    d,
    info.outputPath('sidebar-edges.png'),
    {
      address,
      tab,
    },
    [7, 8, 9, 10, 12, 16, 19],
    [38, 93, 138, 174, 216, 247, 255],
    [0, 0, 21, 90, 176, 238, 255],
  )
})

test('the return button on a pin rounds both sides until the tab is active', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const pin = d.page.locator('.side-row.tab.away')
  const button = pin.locator('.return-pin')
  await d.page.addStyleTag({
    content: `
    .app .sidebar {
      background: black !important;
      --active-shadow: none;
      --hover-fill: white;
      --active-fill: white;
      --rgb: 0 0 0;
    }
    .app .sidebar .developer-outline { visibility: hidden; }
  `,
  })
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await button.hover()
  await checkEdges(
    d,
    info.outputPath('return-pin.png'),
    { button },
    [7, 8, 9, 10, 12, 16, 25, 30, 35, 18],
    [38, 93, 138, 174, 216, 247, 172, 0, 0, 252],
    [0, 0, 21, 90, 176, 238, 118, 0, 0, 251],
  )
  await pin.locator('.row-title').click()
  await expect(pin).toHaveClass(/current/)
  await button.hover()
  // The left corners follow the active fill with a 4.8% darkening.
  // The last covered column is 35. The next one is solid white.
  await checkEdges(
    d,
    info.outputPath('return-pin-active.png'),
    { button },
    [7, 8, 9, 10, 12, 16, 25, 30, 35, 36],
    [38, 91, 134, 168, 207, 236, 243, 243, 243, 255],
    [0, 0, 21, 88, 170, 227, 243, 243, 243, 255],
  )
})

test('the header, dock and tab controls share a six-point corner at three different widths', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await d.guest('document.querySelector("audio").play().then(()=>true)')
  await expect(d.page.locator('.tab-speaker')).toBeVisible()
  const p = d.page
  await p.mouse.move(600, 280)
  const controls = {
    sidebar: '.window-header .sidebar-button',
    speaker: '.side-row .tab-speaker',
    library: '.library-trigger',
    create: '.plus-btn',
    space: '.space-dots .space-dot',
    close: '.side-row .row-close',
  }
  // Light up the hover surfaces simultaneously without moving the
  // pointer. Even a short tooltip could cover the edge under test.
  await p.addStyleTag({
    content: `
    .app .sidebar { background: black !important; }
    .side-row::before { visibility: hidden !important; }
    .app .sidebar .row-close { display: flex !important; }
    .app .sidebar :is(${Object.values(controls).join(',')}) { opacity: 1 !important; }
    .app .sidebar :is(${Object.values(controls).join(',')})::before { background:white !important; }
  `,
  })
  const buttons = Object.fromEntries(
    Object.entries(controls).map(([name, selector]) => [name, p.locator(selector).first()]),
  )
  await checkEdges(
    d,
    info.outputPath('sidebar-button-edges.png'),
    buttons,
    [2, 3, 4, 5, 6, 7, 8, 9],
    [26, 112, 175, 217, 232, 245, 249, 255],
    [0, 0, 93, 174, 216, 235, 247, 255],
  )
})

for (const kind of ['Favorite', 'tab']) {
  test(`the Peek badge on a ${kind} has six-point continuous corners`, async ({ desktop: d }, info) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    if (kind === 'Favorite') {
      await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
      await expect(p.locator('.favorite')).toBeVisible()
    }
    await p.mouse.move(600, 280)
    await d.guestClick('#link', ['shift'])
    await d.ready('Italian Gardens')
    const badge = p.locator((kind === 'Favorite' ? '.favorite' : '.side-row') + ' .peek-badge')
    await expect(badge).toBeVisible()
    // Isolate the backing layer. Its outer shadow and favicon have
    // different geometry, and the spring can overshoot both edges.
    await p.addStyleTag({
      content: `
      .app .sidebar, .app .favorite {background:black!important;}
      .app .sidebar :is(.favorite,.side-row)::before,
      .app .sidebar :is(.favorite,.side-row)::after,
      .app .sidebar .developer-outline,
      .app .sidebar .peek-badge > * {visibility:hidden!important;}
      .app .sidebar .peek-badge { animation:none!important;box-shadow:none!important;--badge-fill:white!important;}
    `,
    })
    await checkEdges(
      d,
      info.outputPath('badge-' + kind + '.png'),
      { [kind]: badge },
      [2, 3, 4, 5, 6, 7, 8, 9],
      [26, 112, 175, 217, 232, 245, 249, 255],
      [0, 0, 93, 174, 216, 235, 247, 255],
    )
  })
}

// Compare the first pixel row to the 62 × 36 and 28 × 28 pt layers
// in corner-samples.swift. Capture the composed frame at device scale.
async function checkEdges(
  d: Desktop,
  path: string,
  controls: Record<string, Locator>,
  columns: number[],
  standard: number[],
  retina: number[],
) {
  const locators = Object.values(controls)
  await Promise.all(locators.map((locator) => expect(locator).toBeVisible()))
  const read = async () => {
    // snap waits for the entrance animations to finish. A visible
    // control can still be moving when we start that wait.
    await d.snap(path)
    const boxes = await Promise.all(locators.map(async (locator) => (await locator.boundingBox())!))
    const viewport = await d.page.evaluate(() => innerWidth)
    return d.app.evaluate(
      ({ nativeImage }, { path, boxes, viewport, columns }) => {
        const image = nativeImage.createFromPath(path)
        const { width } = image.getSize()
        const scale = width / viewport
        const buf = image.toBitmap()
        const readings = boxes.map((box) => {
          const left = Math.round(box.x * scale)
          const top = Math.round(box.y * scale)
          return columns.map((x) => buf[4 * (top * width + left + x * scale)])
        })
        // A Favorite's real badge is already white. Check for the
        // black backing as well as a white center before sampling.
        const outside = boxes.map(
          (box) => buf[4 * (Math.round(box.y * scale) * width + Math.round(box.x * scale))],
        )
        return { scale, readings, boxes, outside }
      },
      { path, boxes, viewport, columns },
    )
  }
  // On the first frame after a style change the compositor can still
  // have the old colors. Wait for the white center of the straight edge.
  const names = Object.keys(controls)
  let frame: Awaited<ReturnType<typeof read>>
  await expect
    .poll(
      async () => {
        frame = await read()
        return frame.readings.flatMap((row, i) =>
          frame.outside[i] <= 10 && row[row.length - 1] >= 245
            ? []
            : [{ name: names[i], box: frame.boxes[i], outside: frame.outside[i], row }],
        )
      },
      { intervals: [100, 250, 500] },
    )
    .toEqual([])
  const { scale, readings } = frame!
  expect([1, 2]).toContain(scale)
  const expected = scale === 2 ? retina : standard
  for (const [index, samples] of readings.entries()) {
    for (const [x, ink] of samples.entries())
      expect(
        Math.abs(ink - expected[x]),
        names[index] + ' at x=' + columns[x] + ' measured ' + ink,
      ).toBeLessThanOrEqual(10)
  }
}
