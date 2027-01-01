import { test, expect } from './browser'
import { join } from 'node:path'
import { systemSymbols } from '../../src/shared/systemSymbols'

test('Compare Site Control sizes on Mac', async ({ desktop: d }, info) => {
  test.skip(process.platform !== 'darwin')
  test.setTimeout(89000)
  await d.skip()
  const shapes: Record<string, number[][]> = {
    siteShare: [
      [0, 1],
      [13.5, 14, 14.5],
      [17, 17.5, 18],
    ],
    sitePhoto: [
      [0, 1],
      [18.5, 19, 19.5],
      [14.5, 15, 15.5],
    ],
    siteScan: [
      [0, 1],
      [14, 14.5, 15],
      [17.5, 18, 18.5],
    ],
    siteLock: [[1], [9, 9.5, 10], [13, 13.5, 14]],
  }
  const page = d.page
  for (const key of ['siteShare', 'sitePhoto', 'siteScan', 'siteLock'] as const) {
    const [symbol, points] = systemSymbols[key]
    const samples = await d.app.evaluate(
      ({ nativeImage }, { path, symbol, points }) => {
        const kit = process.getBuiltinModule('node:module')!.createRequire(path)(path)
        const result: string[] = []
        for (let weight = 0; weight < 4; weight++) {
          for (let i = 0; i < 40; i++) {
            const png = kit.symbolImage(symbol, points + (i - 20) / 4, weight, 4)
            if (!png) throw Error(symbol)
            const image = nativeImage.createFromBuffer(png)
            const { width, height } = image.getSize()
            const pixels = image.toBitmap()
            let l = width,
              r = -1,
              t = height,
              b = -1
            for (let y = 0; y < height; y++)
              for (let x = 0; x < width; x++) {
                if (pixels[(y * width + x) * 4 + 3] < 8) continue
                l = Math.min(l, x)
                r = Math.max(r, x)
                t = Math.min(t, y)
                b = Math.max(b, y)
              }
            if (r < l) throw Error(symbol + ' empty')
            result.push(image.crop({ x: l, y: t, width: r - l + 1, height: b - t + 1 }).toDataURL())
          }
        }
        return result
      },
      { path: join(process.cwd(), 'dist', 'window.node'), symbol, points },
    )
    expect(samples).toHaveLength(160)
    const [weights, widths, heights] = shapes[key]
    const group: { a: number; w: number; h: number }[] = []
    for (const w of widths)
      for (const h of heights)
        for (const weight of weights) {
          for (let j = 0; j < 20; j++) group.push({ a: weight * 40 + j * 2, w, h })
        }
    const size = 44,
      cols = 22,
      rows = 13,
      batch = cols * rows
    for (let start = 0; start < group.length; start += batch) {
      await page.evaluate(
        async ({ checks, samples, size, cols }) => {
          document.getElementById('sample-sheet')?.remove()
          const root = document.createElement('div')
          root.id = 'sample-sheet'
          root.style.cssText =
            'all:initial;position:fixed;inset:0;display:block;background:#000;z-index:200000'
          await Promise.all(
            checks.map(async ({ a, w, h }, i) => {
              const uri = samples[a]
              const icon = new Image()
              icon.src = uri
              await icon.decode()
              const mask = document.createElement('div')
              const x = (i % cols) * size + size / 2 - w
              const y = Math.floor(i / cols) * size + size / 2 - h
              mask.style.cssText =
                'all:initial;position:absolute;display:block;background:#fff;mask-size:100% 100%;mask-image:url("' +
                uri +
                '");'
              mask.style.width = w * 2 + 'px'
              mask.style.height = h * 2 + 'px'
              mask.style.left = x + 'px'
              mask.style.top = y + 'px'
              root.appendChild(mask)
            }),
          )
          document.body.appendChild(root)
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        },
        { checks: group.slice(start, start + batch), samples, size, cols },
      )
      await page.screenshot({
        path: info.outputPath('site-ink-' + key + start + '.png'),
        clip: { x: 0, y: 0, width: cols * size, height: rows * size },
        scale: 'css',
      })
    }
  }
})
