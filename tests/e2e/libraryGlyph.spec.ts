import { writeFile } from 'node:fs/promises'
import { expect, test } from './browser'

test('Library keeps a 32 pt hit area, animates each piece once and turns off the exchange with Reduce Motion', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const button = p.getByRole('button', { name: 'Library', exact: true })
  const box = (await button.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  expect(box.width).toBe(32)
  expect(box.height).toBe(32)
  await p.mouse.move(x + 17, y)
  await button.evaluate((node) => {
    // Keep the dark background uniform for the intensity and width samples.
    const root = node.parentElement!
    root.classList.add('light-ink')
    root.style.setProperty('--rgb', '255 255 255')
    root.style.background = '#444445'
    root.style.color = 'rgb(255 255 255 / .54)'
    const star = node.querySelector('.library-star')!
    star.addEventListener(
      'transitionrun',
      () => {
        requestAnimationFrame(() => {
          const animated = node
            .getAnimations({ subtree: true })
            .filter((a) => a.id.startsWith('library-'))
          for (const item of animated) {
            item.pause()
            item.currentTime = 160
          }
        })
      },
      { once: true },
    )
  })
  const light = button.locator('.library-light')
  await expect(light).toHaveCSS('opacity', '0')
  // CDP screenshots can recenter the pointer at 2x, starting an exit
  // during the very frame being compared. Sample the native surface.
  const take = async (stage: string) => {
    const window = await d.app.browserWindow(p)
    try {
      const data = await window.evaluate(async (win, rect) => {
        const image = await win.capturePage(rect)
        return image.toPNG({ scaleFactor: image.getScaleFactors().at(-1) }).toString('base64')
      }, box)
      await writeFile(info.outputPath('library-glyph-' + stage + '.png'), Buffer.from(data, 'base64'))
    } finally {
      await window.dispose()
    }
  }
  await take('rest')
  await p.mouse.move(x + 15, y)
  const dot = button.locator('.library-dot circle')
  await expect(dot).toHaveCSS('opacity', '0')
  await p.mouse.move(x, y)
  const exchange = await button.evaluate((node) => {
    const animations = node.getAnimations({ subtree: true })
    const triangle = animations.find((a) => a.id === 'library-triangle')!
    const read = () => {
      const style = getComputedStyle(node.querySelector('.library-triangle path')!)
      return { scale: parseFloat(style.scale), opacity: Number(style.opacity) }
    }
    const before = read()
    triangle.currentTime = 165
    const after = read()
    for (const a of animations) a.finish()
    return { duration: triangle.effect!.getTiming().duration, before, after }
  })
  expect(exchange.duration).toBe(440)
  expect(exchange.before.opacity).toBe(0)
  expect(exchange.after.scale).toBeGreaterThan(1.3)
  await expect(light).toHaveCSS('opacity', '1')
  await expect(dot).toHaveCSS('opacity', '1')
  await expect(button.locator('.library-figures')).toHaveCSS('opacity', '0.86')
  await button.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations({ subtree: true }).map((a) => a.finished))
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
  await take('raised')
  const slot = await button.locator('.library-box').evaluate((node) => {
    const path = node as SVGPathElement
    const open = (x: number, y: number) => !path.isPointInFill(new DOMPoint(x, y))
    return [
      open(13.99, 18),
      open(14.01, 18),
      open(17.99, 18),
      open(18.01, 18),
      open(16, 16.99),
      open(16, 17.01),
      open(16, 18.99),
      open(16, 19.01),
    ]
  })
  expect(slot).toEqual([false, true, true, false, false, true, true, false])
  await p.mouse.move(x + 17, y)
  await expect(light).toHaveCSS('opacity', '0')
  await expect
    .poll(() => button.evaluate((node) => node.getAnimations({ subtree: true }).length))
    .toBe(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.mouse.move(x - 15, y)
  await expect(light).toHaveCSS('opacity', '1')
  expect(await button.evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0)
  await p.mouse.move(x - 17, y)
  await expect(light).toHaveCSS('opacity', '0')
})
