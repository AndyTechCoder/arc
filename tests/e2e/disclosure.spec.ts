import { test, expect } from './browser'

test('a folder moves the following row 41 pt per entry with different opening and closing curves', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const content = p.locator('.folder-contents')
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  const position = async () =>
    (await p.getByRole('button', { name: 'New Tab', exact: true }).boundingBox())!.y
  const top = await position()
  const sample = async () =>
    folder.evaluate(async (f) => {
      const box = f.nextElementSibling!
      ;(f as HTMLElement).click()
      await new Promise(requestAnimationFrame)
      const animation = box.getAnimations()[0]
      animation.pause()
      const { duration, easing } = animation.effect!.getTiming()
      animation.currentTime = Number(duration) / 2
      return { duration, easing, height: box.getBoundingClientRect().height }
    })
  const open = await sample()
  expect(open).toMatchObject({ duration: 200, easing: 'ease-out' })
  expect(open.height).toBeCloseTo(56.14, 0)
  await expect(content.locator('.side-row')).toHaveCount(2)
  await content.evaluate((el) => el.getAnimations()[0].finish())
  await expect.poll(position).toBe(top + 82)
  await d.snap(info.outputPath('folder-expanded.png'))
  const closed = await sample()
  expect(closed).toMatchObject({ duration: 250, easing: 'ease' })
  expect(closed.height).toBeCloseTo(16.2, 0)
  await expect(content.locator('.side-row')).toHaveCount(0)
  await content.evaluate((el) => el.getAnimations()[0].finish())
  await expect.poll(position).toBe(top)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await folder.click()
  expect(await content.evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(await position()).toBe(top + 82)
})

test('empty sidebar search shortens the 13 pt label at narrow widths while the Command Bar keeps its prompt', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const address = p.locator('.sidebar .address.empty')
  await expect(address).toHaveText('Search or Enter URL...')
  await d.snap(info.outputPath('search-wide.png'))
  const divider = p.getByRole('separator', { name: 'Resize Sidebar' })
  const grip = (await divider.boundingBox())!
  const width = Number(await divider.getAttribute('aria-valuenow'))
  const x = grip.x + grip.width / 2
  await p.mouse.move(x, 185)
  await p.mouse.down()
  await p.mouse.move(x + 164 - width, 185, { steps: 5 })
  await p.mouse.up()
  await p.mouse.move(560, 190)
  await expect(address).toHaveText('Search...')
  const text = address.locator('.address-body span')
  const svg = address.locator('svg')
  await expect(text).toHaveCSS('font-size', '13px')
  await d.snap(info.outputPath('search-empty.png'))
  const b = (await address.boundingBox())!
  const icon = (await svg.boundingBox())!
  expect(icon.x + icon.width / 2 - b.x).toBe(17.5)
  expect(icon.y + icon.height / 2 - b.y).toBe(18)
  expect((await text.boundingBox())!.x - b.x).toBe(34)
  await address.click()
  await expect(p.getByRole('combobox', { name: /Search or Enter URL/ })).toBeFocused()
})

test('the Search hint slides the 21 pt difference from the URL on entry and return without moving its button', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const address = p.locator('.sidebar .address')
  const label = address.locator('.address-body span')
  const initial = await label.textContent()
  const change = async (empty: boolean) => {
    const dest = p.getByRole('button', {
      name: empty ? 'Switch to Work' : 'Switch to Personal',
      exact: true,
    })
    await expect(p.locator('.space-sliding')).toHaveCount(0)
    return dest.evaluate(async (button: HTMLElement, empty) => {
      const parent = document.querySelector<HTMLElement>('.sidebar .address')!
      const body = parent.querySelector('button')!
      const text = body.querySelector('span')!
      const glass = body.querySelector('svg')!
      button.click()
      for (let i = 0; i < 60 && parent.classList.contains('empty') !== empty; i++)
        await new Promise(requestAnimationFrame)
      const get = (el: Element) =>
        el
          .getAnimations()
          .find((a) => a instanceof CSSTransition && a.transitionProperty === 'translate')
      const movement = get(text),
        mark = get(glass)
      if (!movement || !mark)
        return { text: text.textContent, empty: parent.classList.contains('empty') }
      const motions = parent.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition)
      for (const a of motions) a.pause()
      const stages = [0, 1000 / 60, 2000 / 60, 3000 / 60, 4000 / 60, 5000 / 60, 6000 / 60, 120].map(
        (time) => {
          for (const a of motions) a.currentTime = time
          const rect = parent.getBoundingClientRect()
          return {
            x: text.getBoundingClientRect().x - rect.x,
            icon: glass.getBoundingClientRect().x - rect.x,
            left: body.getBoundingClientRect().x - rect.x,
            opacity: getComputedStyle(text).opacity,
          }
        },
      )
      for (const a of motions) a.currentTime = 50
      return {
        stages,
        text: text.textContent,
        duration: movement.effect!.getTiming().duration,
        glass: mark.effect!.getTiming().duration,
      }
    }, empty)
  }
  for (const empty of [true, false]) {
    const result = await change(empty)
    expect(result).toMatchObject({
      duration: 120,
      glass: empty ? 108 : 67,
      text: empty ? 'Search or Enter URL...' : initial,
    })
    const frames = result.stages!
    const distance = [21, 16.5, 12.5, 8.9, 5.5, 3, 1, 0]
    for (const [i, f] of frames.entries()) {
      expect(f.opacity).toBe('1')
      expect(f.left).toBe(0)
      expect(Math.abs(f.x - (empty ? 34 - distance[i] : 13 + distance[i]))).toBeLessThan(0.35)
    }
    expect(frames[empty ? 0 : 7].icon).toBeLessThan(-13)
    expect(frames[empty ? 7 : 0].icon).toBe(10.5)
    if (process.env.ARC_DETAIL_SAMPLES === '1')
      await d.snap(info.outputPath(empty ? 'search-in.png' : 'search-out.png'))
    await address.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.finish()))
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  expect(await change(true)).toEqual({ empty: true, text: 'Search or Enter URL...' })
  await expect(label).toBeVisible()
  expect((await label.boundingBox())!.x - (await address.boundingBox())!.x).toBe(34)
})
