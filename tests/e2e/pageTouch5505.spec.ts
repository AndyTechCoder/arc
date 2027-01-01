import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'

for (const smart of [true, false]) {
  const name = smart ? 'Smart Zoom' : 'trackpad pinch'
  test(`AppKit ${name} targets the paragraph under the pointer without scaling the sidebar`, async ({
    desktop: d,
  }, info) => {
    test.skip(
      process.platform !== 'darwin' || process.env.ARC_NATIVE_PAGES === '0',
      'AppKit page gestures',
    )
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const session = await p.context().newCDPSession(p)
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    const side = await p.locator('.sidebar').first().boundingBox()
    const frame = await p.locator('.page-frame.active webview').boundingBox()
    if (!frame) throw Error('missing page frame')
    const initial = await d.guest<number[]>(`(()=>{
      document.documentElement.innerHTML='<head><title>Two taps</title></head><body style="margin:0;min-height:1800px"><article style="margin:6vh 0 0 31vw;width:28vw;font:16px/1.5 Georgia"><h1>The olive tree</h1>'+'The olive trees on this terrace grow along the stone wall above the sea. '.repeat(24)+'</article></body>'
      return [innerWidth,innerHeight,devicePixelRatio]
    })()`)
    const path = buildFixture(d)
    const point = {
      x: Math.floor(frame.x + frame.width * 0.45),
      y: Math.floor(frame.y + frame.height * 0.32),
    }
    const gesture = (step = -1) =>
      d.app.evaluate(
        (_electron, { path, x, y, step }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          return req(path).pageMagnify(x, y, step)
        },
        { path, ...point, step },
      )
    const scale = () => d.guest<number>('visualViewport.scale')
    await expect.poll(scale).toBe(1)
    await p.mouse.move(point.x, point.y)
    if (smart) expect(await gesture()).toBeTruthy()
    else {
      const samples = []
      for (let step = 0; step <= 12; step++) {
        expect(await gesture(step)).toBeTruthy()
        await p.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
        samples.push(await scale())
      }
      console.log('SAMPLES', JSON.stringify(samples))
    }
    await p.waitForTimeout(400)
    console.log(
      'VISUAL',
      name,
      await d.guest(
        '[visualViewport.scale,visualViewport.pageLeft,visualViewport.pageTop,visualViewport.width,innerWidth]',
      ),
    )
    await d.snap(info.outputPath(smart ? 'page-smart-zoom.png' : 'page-mac-pinch.png'))
    await expect.poll(scale).toBeGreaterThan(1.15)
    expect(await d.guest('[innerWidth,innerHeight,devicePixelRatio]')).toEqual(initial)
    expect(await p.locator('.sidebar').first().boundingBox()).toEqual(side)
    expect(await p.evaluate(() => visualViewport!.scale)).toBe(1)
    expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.zoom).toBeUndefined()
    if (smart) expect(await gesture()).toBeTruthy()
    else await d.guestKey('0', [primary])
    await expect.poll(scale).toBeCloseTo(1, 2)
  })
}
