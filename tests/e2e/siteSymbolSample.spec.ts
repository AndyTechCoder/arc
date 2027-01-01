import { test, expect } from './browser'
import { join } from 'node:path'
import { systemSymbols } from '../../src/shared/systemSymbols'

test('Site Control symbol comparisons on Mac', async ({ desktop: d }, info) => {
  test.skip(process.platform !== 'darwin')
  await d.skip()
  const page = d.page
  for (const key of [
    'siteShare',
    'sitePhoto',
    'siteScan',
    'siteHammer',
    'siteGear',
    'siteLock',
    'siteMore',
  ] as const) {
    const [symbol, points, , w, h] = systemSymbols[key]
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
    await page.evaluate(
      async ({ w, h, samples }) => {
        document.getElementById('sample-sheet')?.remove()
        const root = document.createElement('div')
        root.id = 'sample-sheet'
        root.style.cssText =
          'all:initial;position:fixed;inset:0;display:block;background:#000;z-index:200000'
        await Promise.all(
          samples.map(async (uri, i) => {
            const icon = new Image()
            icon.src = uri
            await icon.decode()
            for (const scale of [2, 1]) {
              const mask = document.createElement('div')
              const size = 48
              const x = (i % 20) * size + (size - w * scale) / 2
              const y = Math.floor(i / 20) * size + (size - h * scale) / 2
              mask.style.cssText =
                'all:initial;position:absolute;display:block;background:#fff;mask-size:100% 100%;mask-image:url("' +
                uri +
                '");'
              mask.style.width = w * scale + 'px'
              mask.style.height = h * scale + 'px'
              mask.style.left = scale === 1 ? (i % 40) * 24 + (24 - w) / 2 + 'px' : x + 'px'
              mask.style.top =
                scale === 1 ? Math.floor(i / 40) * 24 + 384 + (24 - h) / 2 + 'px' : y + 'px'
              root.appendChild(mask)
            }
          }),
        )
        document.body.appendChild(root)
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      },
      { w, h, samples },
    )
    await page.screenshot({
      path: info.outputPath('site-symbol-' + key + '.png'),
      clip: { x: 0, y: 0, width: 960, height: 480 },
      scale: 'css',
    })
  }
})
