import { test, expect } from './browser'
import { join } from 'node:path'

test('Peek symbol coverage at two display scales', async ({ desktop: d }) => {
  test.skip(process.platform !== 'darwin')
  await d.skip()
  const page = d.page
  const session = await page.context().newCDPSession(page)
  const metrics = [
    ['xmark', 12, 55.6, 12],
    ['arrow.up.left.and.arrow.down.right', 14.5, 57.28, 13],
    ['square.split.2x1', 14, 92.64, 13],
  ] as const
  const samples = await d.app.evaluate(
    ({ nativeImage }, { path, metrics }) => {
      const kit = process.getBuiltinModule('node:module')!.createRequire(path)(path)
      const result: {
        symbol: string
        points: number
        dimension: number
        uri: string
        target: number
        standard: number
      }[] = []
      for (const [symbol, dimension, target, standard] of metrics)
        for (let points = 8; points <= 19; points += 0.25) {
          const png = kit.symbolImage(symbol, points, 2, 4)
          if (!png) continue
          const image = nativeImage.createFromBuffer(png)
          const { width, height } = image.getSize()
          const pixels = image.toBitmap()
          let l = width,
            r = -1,
            t = height,
            b = -1
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++)
              if (pixels[(y * width + x) * 4 + 3] >= 8) {
                l = Math.min(l, x)
                r = Math.max(r, x)
                t = Math.min(t, y)
                b = Math.max(b, y)
              }
          if (r < l) continue
          result.push({
            symbol,
            points,
            dimension,
            uri: image.crop({ x: l, y: t, width: r - l + 1, height: b - t + 1 }).toDataURL(),
            target,
            standard,
          })
        }
      return result
    },
    { path: join(process.cwd(), 'dist', 'window.node'), metrics },
  )
  expect(samples.length).toBe(135)
  const columns = 15,
    size = 38
  for (const scale of [2, 1]) {
    const rect = { width: size * columns, height: size * Math.ceil(samples.length / columns) }
    await session.send('Emulation.setDeviceMetricsOverride', {
      ...rect,
      mobile: false,
      deviceScaleFactor: scale,
    })
    await page.evaluate(
      async ({ samples, columns, size, rect }) => {
        document.getElementById('sample-sheet')?.remove()
        const root = document.createElement('div')
        root.id = 'sample-sheet'
        root.style.cssText =
          'all:initial;position:fixed;left:0;top:0;background:#000;z-index:200000;width:' +
          rect.width +
          'px;height:' +
          rect.height +
          'px'
        await Promise.all(
          samples.map(async ({ dimension, uri }, i) => {
            const icon = new Image()
            icon.src = uri
            await icon.decode()
            const mask = document.createElement('div')
            const x = (i % columns) * size + (size - dimension) * 0.5
            const y = Math.floor(i / columns) * size + (size - dimension) * 0.5
            mask.style.cssText =
              'all:initial;position:absolute;display:block;background:#fff;left:' +
              x +
              'px;top:' +
              y +
              'px;width:' +
              dimension +
              'px;height:' +
              dimension +
              'px;mask-image:url("' +
              uri +
              '");mask-size:100% 100%'
            root.appendChild(mask)
          }),
        )
        document.body.appendChild(root)
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      },
      { samples, columns, size, rect },
    )
    const png = await page.screenshot({ clip: { x: 0, y: 0, ...rect }, scale: 'device' })
    const areas = await d.app.evaluate(
      ({ nativeImage }, { png, count, columns, size, scale }) => {
        const pic = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
        const { width, height } = pic.getSize()
        if (width !== columns * size * scale) throw Error('wrong width ' + width + ' ' + height)
        const data = pic.toBitmap()
        return Array.from({ length: count }, (_, i) => {
          const x0 = (i % columns) * size * scale,
            y0 = Math.floor(i / columns) * size * scale
          let area = 0,
            dx = 0,
            dy = 0,
            edges = 0
          for (let y = 0; y < size * scale; y++)
            for (let x = 0; x < size * scale; x++) {
              const a = data[((y + y0) * width + x + x0) * 4] / 255
              area += a
              dx += a * (x + 0.5 - (size * scale) / 2)
              dy += a * (y + 0.5 - (size * scale) / 2)
              edges += a * (1 - a)
            }
          return [area / (scale * scale), dx / (area * scale), dy / (area * scale), edges / scale].map(
            (v) => Math.round(v * 100) / 100,
          )
        })
      },
      { png: png.toString('base64'), count: samples.length, columns, size, scale },
    )
    for (const [symbol] of metrics) {
      const a = samples
        .map(({ points, symbol, target, standard }, i) => ({
          points,
          symbol,
          standard,
          values: areas[i],
          error: Math.abs(areas[i][0] - target),
        }))
        .filter((s) => s.symbol === symbol)
      const options = a.sort((a, b) => a.error - b.error).slice(0, 5)
      const row = (item: (typeof a)[number]) => [item.points, ...item.values]
      console.log(
        'PeekSymbolMetric',
        JSON.stringify({
          scale,
          symbol,
          default: row(a.find((item) => item.standard === item.points)!),
          best: options.map(row),
        }),
      )
    }
  }
})
