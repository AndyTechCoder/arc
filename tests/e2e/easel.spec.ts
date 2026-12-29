import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Locator, Page } from 'playwright'
import { expect, test, mod, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

async function easel(d: Desktop) {
  await d.skip()
  await d.page.evaluate(() => window.arc.request('command', { id: 'newEasel' }))
  const p = d.page
  const canvas = p.getByLabel('Easel canvas')
  const title = p.getByLabel('Easel title')
  await expect(canvas).toBeVisible()
  const toolbar = p.getByRole('toolbar', { name: 'Easel tools' })
  const tool = (name: string) => toolbar.getByRole('button', { name, exact: true })
  const frame = p.locator('.easel-frame')
  const handle = (key: string) => frame.locator('[data-handle="' + key + '"]')
  return { p, canvas, title, toolbar, tool, frame, handle }
}

async function current(d: Desktop) {
  const doc = Object.values((await d.snapshot()).docs).find((doc) => doc.type === 'easel')
  if (!doc || doc.type !== 'easel') throw new Error('No open Easel')
  return doc
}

async function rect(el: Locator) {
  const r = await el.boundingBox()
  if (!r) throw new Error('No frame for ' + el.toString())
  return r
}
async function drag(p: Page, el: Locator, dx: number, dy: number) {
  const r = await rect(el)
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + dy, { steps: 9 })
  await p.mouse.up()
}

test('New Easel starts in Today, selects its centered title and fixes the toolbar while zooming or scrolling', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, toolbar, tool, frame, handle } = await easel(d)
  await expect(title).toBeFocused()
  expect(
    await title.evaluate((el: HTMLTextAreaElement) =>
      el.value.substring(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('Untitled Easel')
  const paper = await rect(canvas)
  const scale = paper.width / 1000
  const titleFrame = await rect(frame)
  expect(titleFrame.x + titleFrame.width / 2).toBeCloseTo(paper.x + paper.width / 2, 0)
  expect(titleFrame.y - paper.y).toBeCloseTo(52 * scale, 0)
  expect(titleFrame.width).toBeCloseTo(894 * scale, 0)
  await expect(p.getByRole('group', { name: 'Title style' })).toBeVisible()
  await d.snap(info.outputPath('easel-new.png'))
  const bar = await rect(toolbar)
  expect(bar.x - paper.x).toBe(16)
  expect(bar.width).toBe(313)
  expect(bar.height).toBe(44)
  expect((await rect(tool('Duplicate'))).x - bar.x).toBe(273)
  expect(paper.y + paper.height - bar.height - bar.y).toBe(16)
  const first = await rect(tool('Pointer'))
  expect(first).toMatchObject({ width: 36, height: 36 })
  expect((await rect(tool('Freehand'))).x - first.x).toBe(6 * 38)
  await title.fill('Our favorite restaurants')
  await title.press(mod + '+f')
  await expect(title).toBeFocused()
  await expect(p.locator('.find-bar')).toHaveCount(0)
  await title.press('Enter')
  await expect(p.locator('.side-row.current')).toContainText('Our favorite restaurants')
  const data = await d.snapshot()
  const doc = await current(d)
  const tab = Object.values(data.items).find(
    (i) => i.kind === 'tab' && i.pages.some((page) => page.url === 'arc://easel/' + doc.id),
  )
  expect(data.spaces[0].today).toContain(tab?.id)
  await tool('Rectangle').click()
  await canvas.click({ position: { x: 284, y: 250 } })
  await expect(frame).toHaveClass(/rectangle/)
  const initial = await rect(frame)
  expect(initial.width).toBeCloseTo(200 * scale, 0)
  expect(initial.height).toBeCloseTo(200 * scale, 0)
  const palette = p.getByRole('group', { name: 'Drawing Color' })
  await expect(palette).toHaveCSS('width', '180px')
  await expect(palette).toHaveCSS('height', '69px')
  await expect(palette.getByRole('button')).toHaveCount(11)
  await expect(palette.getByLabel('Light Green')).toHaveAttribute('aria-pressed', 'true')
  await palette.getByLabel('Pink').click()
  await d.snap(info.outputPath('easel-rectangle.png'))
  await drag(p, handle('e'), 100, 48)
  const wider = await rect(frame)
  expect(wider.width - initial.width).toBeCloseTo(100, 0)
  expect(wider.height).toBe(initial.height)
  await applicationAction(d, 'zoomIn')
  await expect.poll(async () => (await rect(frame)).width).toBeCloseTo(wider.width * 1.25, 0)
  await applicationAction(d, 'resetZoom')
  await expect.poll(async () => (await rect(frame)).width).toBeCloseTo(wider.width, 0)
  const menu = () => canvas.click({ button: 'right', position: { x: 70, y: 475 } })
  await pick(d, menu, ['Color Palette', 'Chill'])
  await expect.poll(async () => (await current(d)).palette).toBe('chill')
  await pick(d, menu, ['Use Alignment Guides'])
  await expect.poll(async () => (await current(d)).guides).toBe(false)
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await current(d)).guides).not.toBe(false)
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(async () => (await current(d)).guides).toBe(false)
  await p.mouse.wheel(0, 550)
  await expect.poll(() => p.locator('.easel-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(400)
  expect(await rect(toolbar)).toEqual(bar)
  await d.restart()
  expect((await current(d)).objects[0]).toMatchObject({ shade: 'pink', kind: 'rectangle' })
  expect((await current(d)).palette).toBe('chill')
})

test('Double-clicking blank paper starts selected Easel text at the pointer without saving the sample', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, tool, frame } = await easel(d)
  await title.press('Enter')
  const paper = await rect(canvas)
  const position = { x: 228, y: 242 }
  const input = p.getByLabel('Easel text')
  await canvas.click({ position })
  await expect(frame).toHaveCount(0)
  for (const modifier of ['Shift', mod] as const) {
    await canvas.dblclick({ position, modifiers: [modifier] })
    await expect(input).toHaveCount(0)
  }
  await canvas.dblclick({ position })
  await expect(input).toBeFocused({ timeout: 3500 })
  await expect(input).toHaveValue('Start typing to enter text')
  await expect(tool('Pointer')).toHaveAttribute('aria-pressed', 'true')
  expect(
    await input.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
  ).toEqual([0, 26])
  const field = await rect(frame)
  expect(field.x - paper.x).toBeCloseTo(position.x, 0)
  expect(field.y + field.height / 2 - paper.y).toBeCloseTo(position.y, 0)
  expect((await current(d)).objects).toHaveLength(0)
  await d.snap(info.outputPath('easel-type-selected.png'))
  await p.keyboard.type('Our weekend')
  await input.press('Enter')
  await p.keyboard.type('in London')
  await input.press('Tab')
  await expect
    .poll(async () => (await current(d)).objects.map((o) => o.text))
    .toEqual(['Our weekend\nin London'])
  const inside = { x: position.x + 27, y: position.y }
  await canvas.dblclick({ position: inside, modifiers: ['Shift'] })
  await expect(input).toHaveCount(0)
  await expect(frame).toHaveClass(/text/)
  await canvas.dblclick({ position: inside })
  await expect(input).toHaveValue('Our weekend\nin London')
  await input.press('Escape')
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await current(d)).objects).toHaveLength(0)
  await tool('Text').click()
  await canvas.click({ position })
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Start typing to enter text')
  expect(await rect(frame)).toEqual(field)
  await input.press('Escape')
  await expect(frame).toHaveCount(0)
  await p.keyboard.press(mod + '+Shift+z')
  await expect
    .poll(async () => (await current(d)).objects.map((o) => o.text))
    .toEqual(['Our weekend\nin London'])
})

test('Easel type controls follow the text baseline area and live appearance in screen points', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, frame } = await easel(d)
  await title.press('Enter')
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  await canvas.dblclick({ position: { x: 172, y: 210 } })
  const panel = p.getByRole('group', { name: 'Text style' })
  await expect(panel).toBeVisible({ timeout: 3500 })
  const face = panel.getByLabel('Typeface')
  const larger = panel.getByLabel('Increase text size')
  await expect(panel).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(face).toHaveCSS('font-family', /Georgia|Garamond/)
  await panel.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished))
  })
  const box = await rect(frame),
    palette = await rect(panel)
  expect(palette).toMatchObject({ width: 36, height: 80 })
  expect(box.x - palette.x - palette.width).toBeCloseTo(14, 0)
  expect(palette.y + 40).toBeCloseTo(box.y + box.height / 2, 0)
  await d.snap(info.outputPath('easel-style-light.png'))
  await larger.click()
  await expect(p.getByLabel('Easel text')).toBeFocused()
  await p.keyboard.type('Westminster')
  await expect.poll(async () => (await current(d)).objects[0]?.text).toBe('Westminster')
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(panel).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await expect(face).toHaveCSS('color', /rgb\(2\d\d, 2\d\d, 2\d\d\)/)
  await d.snap(info.outputPath('easel-style-dark.png'))
  await p.getByLabel('Easel text').fill('Westminster\nHackney\nIslington\nHampstead\nChelsea')
  await expect.poll(async () => (await rect(frame)).height).toBeGreaterThan(80)
  expect((await rect(panel)).y).toBeCloseTo((await rect(frame)).y, 0)
  await applicationAction(d, 'zoomIn')
  await expect.poll(async () => (await rect(frame)).width).toBeCloseTo(box.width * 1.25, 0)
  expect(await rect(panel)).toMatchObject({ width: 36, height: 80 })
})

test('Easel text reflows horizontally, changes typeface and undoes typing in one step', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, tool, frame, handle } = await easel(d)
  await title.fill('A book of recipes')
  await tool('Text').click()
  await canvas.click({ position: { x: 120, y: 218 } })
  const text = p.getByLabel('Easel text')
  await text.pressSequentially(
    'Mix the flour with lukewarm water and then let the dough rest for at least an hour.',
  )
  await text.press('Tab')
  const before = await rect(frame)
  await drag(p, handle('e'), 200, 15)
  const after = await rect(frame)
  expect(after.width - before.width).toBeCloseTo(200, 0)
  expect(after.height).toBeLessThan(before.height)
  expect(after.y).toBe(before.y)
  await drag(p, handle('s'), 0, 60)
  expect(await rect(frame)).toEqual(after)
  await p.getByLabel('Increase text size').click()
  expect((await rect(frame)).height).toBeGreaterThan(after.height)
  await pick(d, p.getByLabel('Typeface'), ['Mono'], false, 'left')
  await expect.poll(async () => (await current(d)).objects[0].face).toBe('mono')
  await p.keyboard.press('Enter')
  await expect(text).toHaveCSS('font-family', /Space Mono/)
  await d.snap(info.outputPath('easel-text.png'))
  await text.fill('Bake until golden.')
  await text.press('Tab')
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await current(d)).objects[0]?.text).toMatch(/^Mix the flour/)
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(async () => (await current(d)).objects[0]?.text).toBe('Bake until golden.')
})

test('Easel hover hugs the writing until the full box is picked and its edges resize', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, tool, frame, handle } = await easel(d)
  const hint = p.locator('.easel-text-hover')
  await title.fill('North')
  const heading = await rect(frame)
  const clear = async () => {
    await canvas.click({ position: { x: 45, y: 145 } })
    await expect(frame).toHaveCount(0)
  }
  await clear()
  await p.mouse.move(heading.x + 32, heading.y + heading.height / 2)
  await expect(hint).toBeVisible()
  const label = await rect(hint)
  expect(label.x + label.width / 2).toBeCloseTo(heading.x + heading.width / 2, 0)
  expect(label.width).toBeLessThan(heading.width / 3)
  await tool('Text').click()
  await canvas.click({ position: { x: 135, y: 210 } })
  const text = p.getByLabel('Easel text')
  await text.fill('Pipe\n\nCopper and zinc\n\n\n')
  await text.press('Tab')
  await expect(frame).toHaveClass(/text/)
  const before = await rect(frame)
  await clear()
  // Even the blank part of the text field belongs to its grab area.
  await p.mouse.move(before.x + before.width - 18, before.y + before.height - 5)
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await expect(hint).toHaveCSS('pointer-events', 'none')
  await expect(hint).toHaveCSS('border-radius', '5px')
  await expect(hint).toHaveCSS('box-shadow', /rgb\(108, 186, 217\).*2px/)
  const outline = await rect(hint)
  expect(outline.x).toBeCloseTo(before.x, 0)
  expect(outline.y).toBeCloseTo(before.y, 0)
  expect(outline.width / before.width).toBeGreaterThan(0.27)
  expect(outline.width / before.width).toBeLessThan(0.6)
  expect(outline.height / before.height).toBeCloseTo(0.5, 1)
  await d.snap(info.outputPath('text-hover.png'))
  await p.keyboard.down('Space')
  await expect(hint).toHaveCount(0)
  await p.keyboard.up('Space')
  await expect(hint).toBeVisible()
  const x = before.x + 1,
    y = before.y + before.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await expect(canvas).toHaveCSS('cursor', 'grabbing')
  await p.mouse.move(x + 75, y + 30, { steps: 6 })
  await p.mouse.up()
  await expect(hint).toHaveCount(0)
  const moved = await rect(frame)
  expect(moved.x - before.x).toBeCloseTo(75, 0)
  expect(moved.width).toBeCloseTo(before.width, 0)
  await expect(handle('w')).toHaveCSS('cursor', 'ew-resize')
  await drag(p, handle('w'), 45, 0)
  expect((await rect(frame)).width).toBeCloseTo(before.width - 45, 0)
  await clear()
  await p.mouse.move(moved.x + 55, moved.y + 4)
  await expect(hint).toBeVisible()
  await p.locator('.easel-scroll').evaluate((el) => {
    el.scrollTop = 190
  })
  await expect(hint).toHaveCount(0)
  await expect(canvas).toHaveCSS('cursor', 'default')
})

test('Easel pointer, native context menus, Cut and Paste preserve editable arrow endpoints and layer order', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, tool, frame, handle } = await easel(d)
  await title.fill('A route')
  await tool('Arrow').click()
  await canvas.click({ position: { x: 240, y: 340 } })
  await expect(frame).toHaveClass(/arrow/)
  const initial = await rect(frame)
  await drag(p, handle('end'), 90, -60)
  expect((await rect(frame)).width - initial.width).toBeCloseTo(90, 0)
  await d.snap(info.outputPath('easel-arrow.png'))
  await p.evaluate(() => window.arc.request('clipboard', { text: 'Empty clipboard marker' }))
  await p.keyboard.press(mod + '+c')
  await expect
    .poll(() =>
      d.app.evaluate(async ({ clipboard }) =>
        (await clipboard.read()).some((item) => item.types.includes('image/png')),
      ),
    )
    .toBe(true)
  await p.keyboard.press(mod + '+v')
  await expect.poll(async () => (await current(d)).objects.length).toBe(2)
  const [a, b] = (await current(d)).objects
  expect(b.kind).toBe('arrow')
  expect(b.points).toEqual(a.points)
  expect(b.id).not.toEqual(a.id)
  expect(b.y - a.y).toBeCloseTo(24)
  const r = await rect(frame),
    area = await rect(canvas)
  const menu = () =>
    canvas.click({
      button: 'right',
      position: { x: r.x + r.width / 2 - area.x, y: r.y + r.height / 2 - area.y },
    })
  await pick(d, menu, ['Send to Back'])
  await expect.poll(async () => (await current(d)).objects[0].id).toBe(b.id)
  await pick(d, menu, ['Duplicate'])
  await expect.poll(async () => (await current(d)).objects.length).toBe(3)
  await p.keyboard.press(mod + '+x')
  await expect.poll(async () => (await current(d)).objects.length).toBe(2)
  await pick(d, () => canvas.click({ position: { x: 460, y: 355 }, button: 'right' }), ['Paste'])
  await expect.poll(async () => (await current(d)).objects.length).toBe(3)
  await p.keyboard.press('Backspace')
  await expect.poll(async () => (await current(d)).objects.length).toBe(2)
})

test('Easel headings share the canvas with objects, and image descriptions and thumbnails follow edits', async ({
  desktop: d,
}, info) => {
  const { p, title, canvas, tool, handle, frame } = await easel(d)
  await title.fill('Paint swatches')
  await title.press('Enter')
  const box = await rect(title)
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 116, { steps: 6 })
  await p.mouse.up()
  expect((await rect(title)).y - box.y).toBeCloseTo(116, 0)
  const t = await rect(title)
  await p.mouse.dblclick(t.x + t.width / 2, t.y + t.height / 2)
  await expect(title).toBeFocused()
  await title.fill('Paint samples')
  await tool('Image').click({ button: 'right' })
  await expect(p.getByLabel('More Easel tools')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.getByLabel('More Easel tools')).toHaveCount(0)
  const png = await p.evaluate(() => {
    const item = document.createElement('canvas')
    item.width = 280
    item.height = 150
    const ctx = item.getContext('2d')!
    ctx.fillStyle = '#A32256'
    ctx.fillRect(0, 0, 140, 150)
    ctx.fillStyle = '#731744'
    ctx.fillRect(140, 0, 140, 150)
    return item.toDataURL().split(',')[1]
  })
  await p
    .locator('.easel-editor input[type="file"]')
    .setInputFiles({ name: 'Samples.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(frame).toHaveClass(/image/)
  await drag(p, handle('se'), 56, 24)
  const image = await rect(frame)
  expect(image.width / image.height).toBeCloseTo(280 / 150, 2)
  await canvas.click({ position: { x: 35, y: 145 } })
  await p.mouse.move(image.x + image.width / 2, image.y + image.height / 2)
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await expect(p.locator('.easel-text-hover, .easel-frame')).toHaveCount(0)
  const area = await rect(canvas)
  const menu = () =>
    canvas.click({ button: 'right', position: { x: area.width / 2, y: area.height / 2 } })
  await pick(d, menu, ['Add Alt Text…'])
  const alt = p.getByLabel('Alt text', { exact: true })
  await alt.fill('A pair of magenta swatches')
  await alt.press('Enter')
  await expect.poll(async () => (await current(d)).objects[0].alt).toBe('A pair of magenta swatches')
  await pick(d, menu, ['Set as Easel Thumbnail'])
  const id = (await current(d)).objects[0].id
  await expect.poll(async () => (await current(d)).thumbnail).toBe(id)
  await d.snap(info.outputPath('easel-image.png'))
  await pick(d, menu, ['Delete'])
  await expect.poll(async () => (await current(d)).thumbnail).toBeUndefined()
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await current(d)).thumbnail).toBe(id)
  await pick(d, menu, ['Reset to Default Thumbnail'])
  await expect.poll(async () => (await current(d)).thumbnail).toBeUndefined()
})

test('a pasted address loads a cookie-free preview once, keeps its image after undo and restart, then opens in a tab', async ({
  desktop: d,
}, info) => {
  const { p, title, canvas, frame } = await easel(d)
  const png = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 458
      c.height = 263
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#113322'
      ctx.fillRect(0, 0, 458, 263)
      ctx.fillStyle = '#388146'
      ctx.fillRect(0, 0, 452, 256)
      ctx.font = 'italic 42px Georgia'
      ctx.fillStyle = 'white'
      ctx.fillText('Villa Borghese', 40, 116)
      return c.toDataURL().split(',')[1]
    }),
    'base64',
  )
  const requests: { url: string; cookie?: string; referrer?: string }[] = []
  const server = createServer((req, res) => {
    requests.push({ url: req.url!, cookie: req.headers.cookie, referrer: req.headers.referer })
    if (req.url?.endsWith('.png')) {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(png)
      return
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': 'during=private; Path=/',
    })
    res.end(
      '<!doctype html><title>Visit the Villa</title><meta property="og:title" content="Gardens &amp; Museums"><meta property="og:description" content="Rome"><meta property="og:image" content="/cover.png"><link rel="icon" href="/logo.png"><body><h1>Visit the Villa</h1></body>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/villa#plan'
  try {
    await d.app.evaluate(
      async ({ session }, url) =>
        session.defaultSession.cookies.set({ url, name: 'session', value: 'private' }),
      addr,
    )
    await title.fill('Favorites')
    await title.press('Enter')
    await p.evaluate((url) => window.arc.request('clipboard', { text: url }), addr)
    await p.keyboard.press(mod + '+v')
    await expect(frame).toHaveClass(/link/)
    await expect(frame.locator('i')).toHaveCount(0)
    await expect.poll(async () => (await current(d)).objects[0]?.image).toMatch(/^arc-media:\/\//)
    const item = (await current(d)).objects[0]
    expect(item).toMatchObject({
      href: addr,
      text: 'Gardens & Museums',
      description: 'Rome',
      width: 459,
      height: 324,
    })
    expect(item.favicon).toMatch(/^arc-media:\/\//)
    expect(requests.map((r) => r.url).sort()).toEqual(['/cover.png', '/logo.png', '/villa'])
    expect(requests.every((r) => !r.cookie && !r.referrer)).toBe(true)
    await canvas.hover()
    await expect(canvas).toHaveAttribute('title', 'Gardens & Museums\n' + addr)
    await d.snap(info.outputPath('easel-link.png'))
    await p.keyboard.press(mod + '+z')
    await expect.poll(async () => (await current(d)).objects.length).toBe(0)
    await p.keyboard.press(mod + '+Shift+z')
    await expect.poll(async () => (await current(d)).objects[0]?.image).toBe(item.image)
    await d.restart()
    const again = d.page.getByLabel('Easel canvas')
    await expect(again).toBeVisible()
    await expect
      .poll(() =>
        again.evaluate((el: HTMLCanvasElement) => {
          const color = el.getContext('2d')!.getImageData(el.width * 0.5, el.height * 0.54, 1, 1).data
          return Array.from(color)
        }),
      )
      .toEqual([56, 129, 70, 255])
    expect(requests).toHaveLength(3)
    await again.dblclick()
    await d.ready('Visit the Villa')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('dragging a Today tab onto an Easel adds a card and keeps the source in the sidebar', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'newEasel' }))
  await p.getByLabel('Easel title').fill('Hotel options')
  const paper = await rect(p.getByLabel('Easel canvas'))
  const source = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  // Opening the Easel inserts a row above the drag source. Start the
  // press on the actual tab after its insertion animation.
  await source.hover({ position: { x: 55, y: 18 } })
  const row = await rect(source)
  await p.mouse.down()
  await p.mouse.move(row.x + 72, row.y + 18)
  await p.mouse.move(paper.x + paper.width * 0.53, paper.y + paper.height * 0.48, { steps: 12 })
  await expect(p.locator('.easel-editor.easel-drop')).toBeVisible()
  await p.mouse.up()
  await expect.poll(async () => (await current(d)).objects[0]?.text).toBe('Hotel de Russie')
  await expect(source).toBeVisible()
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  await expect(p.locator('.side-row.current')).toContainText('Hotel options')
  await source.click()
  await d.ready('Hotel de Russie')
})

test('Library opens a saved Easel in Peek with only close and expand controls', async ({
  desktop: d,
}, info) => {
  const { p, title } = await easel(d)
  await title.fill('A route through Rome')
  await title.press('Enter')
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Easels', exact: true }).click()
  await expect(p.getByText('Your Easels are yours to keep')).toBeVisible()
  await d.snap(info.outputPath('easel-library.png'))
  await p.locator('.document-tile').filter({ hasText: 'A route through Rome' }).click()
  await expect(p.locator('.page-frame.peek .easel-editor')).toBeVisible()
  await expect(p.locator('.page-frame.peek .peek-toolbar')).toHaveCount(0)
  await expect(p.locator('.peek-tools button')).toHaveCount(2)
  await d.snap(info.outputPath('easel-peek.png'))
  await p.locator('.page-frame.peek canvas').click({ position: { x: 145, y: 234 } })
  await p.keyboard.press('Escape')
  await expect(p.locator('.page-frame.peek')).toHaveCount(0)
})

test('canvas-only tool shortcuts, hints and the final Duplicate button select and copy shapes', async ({
  desktop: d,
}) => {
  const { p, canvas, title, tool } = await easel(d)
  await title.pressSequentially('torpa')
  await expect(title).toHaveValue('torpa')
  await expect(tool('Pointer')).toHaveAttribute('aria-pressed', 'true')
  await canvas.click({ position: { x: 250, y: 175 } })
  for (const [key, label] of [
    ['o', 'Ellipse'],
    ['p', 'Freehand'],
    ['a', 'Arrow'],
    ['t', 'Text'],
    ['r', 'Rectangle'],
  ]) {
    await p.keyboard.press(key)
    await expect(tool(label)).toHaveAttribute('aria-pressed', 'true')
    expect(await tool(label).evaluate((el) => getComputedStyle(el, '::after').content)).toBe(
      '"' + key + '"',
    )
  }
  await canvas.click({ position: { x: 350, y: 230 } })
  await tool('Duplicate').click()
  await expect.poll(async () => (await current(d)).objects.length).toBe(2)
  await p.keyboard.press('o')
  await p.keyboard.press('v')
  await expect(tool('Pointer')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('p')
  await p.keyboard.press('Escape')
  await expect(tool('Pointer')).toHaveAttribute('aria-pressed', 'true')
})

test('drawing controls stay beside a tall Easel selection and leave every tool available', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, toolbar, tool, frame } = await easel(d)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await title.press('Enter')
  const board = await rect(canvas)
  await tool('Rectangle').click()
  await p.mouse.move(board.x + 36, board.y + 20)
  await p.mouse.down()
  await p.mouse.move(board.x + 160, board.y + board.height - 15, { steps: 10 })
  await p.mouse.up()
  await expect(frame).toHaveClass(/rectangle/)
  const palette = p.getByRole('group', { name: 'Drawing Color' })
  await expect(palette).toBeInViewport({ ratio: 1 })
  const selection = await rect(frame)
  const colors = await rect(palette)
  const bar = await rect(toolbar)
  expect(colors.x).toBeGreaterThan(selection.x + selection.width)
  expect(colors.y + colors.height).toBeLessThan(bar.y)
  await palette.getByLabel('Pink').click()
  await expect.poll(async () => (await current(d)).objects[0].shade).toBe('pink')
  await d.snap(info.outputPath('easel-tall.png'))
  await tool('Ellipse').click()
  await expect(palette).toHaveCount(0)
  await expect(tool('Ellipse')).toHaveAttribute('aria-pressed', 'true')
})

test('Easel pinch-out holds the viewport center while pinch-in follows the pointer, even in a burst', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, toolbar } = await easel(d)
  await title.press('Enter')
  const view = await rect(canvas),
    start = await rect(toolbar)
  const paper = p.locator('.easel-scroll')
  const position = () => paper.evaluate((el) => [el.scrollLeft, el.scrollTop])
  const factor = async () => (await rect(title)).width / (view.width * 0.894)
  // Chromium delivers pinch samples as cancellable wheel events. Send a
  // group in one frame as well as individual samples from the same point.
  const pinch = async (...amounts: number[]) => {
    const taken = await canvas.evaluate((el, amounts) => {
      const area = el.getBoundingClientRect()
      return amounts.map(
        (amount) =>
          !el.dispatchEvent(
            new WheelEvent('wheel', {
              cancelable: true,
              bubbles: true,
              ctrlKey: true,
              clientX: area.x + 44,
              clientY: area.y + 109,
              deltaY: -Math.log(amount) / 0.003,
            }),
          ),
      )
    }, amounts)
    expect(taken.every(Boolean)).toBe(true)
  }
  await applicationAction(d, 'zoomIn')
  await expect.poll(factor).toBeCloseTo(1.25, 3)
  await applicationAction(d, 'zoomIn')
  await expect.poll(factor).toBeCloseTo(1.5625, 3)
  await pinch(0.8)
  await expect.poll(factor).toBeCloseTo(1.25, 3)
  const center = await position()
  expect(Math.abs(center[0] - view.width * 0.125)).toBeLessThan(2)
  expect(Math.abs(center[1] - view.height * 0.125)).toBeLessThan(2)
  await d.snap(info.outputPath('easel-pinch-centered.png'))
  await pinch(1.44)
  await expect.poll(factor).toBeCloseTo(1.8, 3)
  const closer = await position()
  expect(Math.abs(closer[0] + 44 - (center[0] + 44) * 1.44)).toBeLessThan(1)
  expect(Math.abs(closer[1] + 109 - (center[1] + 109) * 1.44)).toBeLessThan(1)
  await paper.evaluate((el) => el.scrollTo(190, 860))
  await pinch(0.9, 0.9, 0.9)
  await expect.poll(factor, { timeout: 3000 }).toBeCloseTo(1.8 * 0.729, 3)
  const away = await position()
  expect(Math.abs(away[0] + view.width / 2 - (190 + view.width / 2) * 0.729)).toBeLessThan(2)
  expect(Math.abs(away[1] + view.height / 2 - (860 + view.height / 2) * 0.729)).toBeLessThan(2)
  await pinch(0.5)
  await expect.poll(factor).toBeCloseTo(1.8 * 0.729 * 0.5, 3)
  const label = await rect(title)
  expect(Math.abs(label.x + label.width / 2 - (view.x + view.width / 2))).toBeLessThan(1)
  expect(await rect(toolbar)).toEqual(start)
})

test('Making space from the left edge of an Easel moves crossing and lower items as one undoable edit', async ({
  desktop: d,
}, info) => {
  const { p, canvas, title, tool, frame } = await easel(d)
  const paper = await rect(canvas)
  const scale = paper.width / 1000
  await title.fill('Lisbon')
  for (const [name, x, y] of [
    ['Rectangle', 214, 182],
    ['Ellipse', 408, 381],
  ] as const) {
    await tool(name).click()
    await canvas.click({ position: { x, y } })
  }
  await canvas.click({ position: { x: 540, y: 255 } })
  const initial = await current(d)
  expect(initial.objects).toHaveLength(2)
  const ys = async () => (await current(d)).objects.map((o) => o.y)
  const before = initial.objects.map((o) => o.y)
  const edges = (dy: number) =>
    canvas.evaluate(
      (el: HTMLCanvasElement, { dy, shapes }) => {
        const ratio = el.width / el.getBoundingClientRect().width
        const scale = el.width / 1000
        return shapes.map((o) =>
          Array.from(
            el
              .getContext('2d')!
              .getImageData(
                Math.floor((o.x + o.width / 2) * scale),
                Math.floor(o.y * scale + dy * ratio),
                1,
                1,
              ).data,
          ),
        )
      },
      { dy, shapes: initial.objects },
    )
  const blue = [108, 186, 217, 255]
  expect(await edges(0)).not.toContainEqual(blue)
  const left = paper.x + 17,
    y = paper.y + 186
  const line = p.locator('.easel-spacing')
  await p.mouse.move(left, y)
  await expect(line).toBeVisible({ timeout: 3000 })
  await expect(line).toHaveAttribute('data-count', '2')
  await expect(canvas).toHaveCSS('cursor', 'ns-resize')
  await expect(frame).toHaveCount(0)
  expect(await rect(line)).toEqual({ x: paper.x, y: y - 1, width: paper.width, height: 2 })
  const grip = await rect(line.locator('i'))
  expect(grip).toMatchObject({ width: 13, height: 13 })
  expect(grip.x - paper.x).toBeCloseTo(11, 0)
  await expect.poll(() => edges(0)).toEqual([blue, blue])
  await d.snap(info.outputPath('easel-make-space.png'))
  await p.mouse.down()
  await p.mouse.move(left + 78, y + 62, { steps: 4 })
  expect((await rect(line)).y).toBeCloseTo(y + 61, 0)
  expect(await ys()).toEqual(before)
  await expect.poll(() => edges(62)).toEqual([blue, blue])
  await d.snap(info.outputPath('easel-moving-space.png'))
  await p.mouse.up()
  await expect(frame).toHaveCount(0)
  await expect(line).toHaveCount(0)
  await expect.poll(() => edges(62)).not.toContainEqual(blue)
  const after = await ys()
  for (const [i, v] of after.entries()) expect((v - before[i]) * scale).toBeCloseTo(62, 0)
  expect((await current(d)).titleFrame).toEqual(initial.titleFrame)
  await p.keyboard.press(mod + '+z')
  await expect.poll(ys).toEqual(before)
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(ys).toEqual(after)
  await applicationAction(d, 'zoomIn')
  await expect.poll(async () => (await rect(title)).width).toBeCloseTo(paper.width * 0.894 * 1.25, 0)
  // The cut now lies between the shapes. The set stays fixed on a drag
  // even when moving the line past the first object.
  const lower = paper.y + 350
  await p.mouse.move(left, lower)
  await expect(line).toHaveAttribute('data-count', '1')
  await p.mouse.down()
  await p.mouse.move(left, lower - 104, { steps: 4 })
  await expect(line).toHaveAttribute('data-count', '1')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  expect(await ys()).toEqual(after)
  await p.mouse.move(left, lower)
  await p.mouse.down()
  await p.mouse.move(left, lower - 53, { steps: 4 })
  await p.mouse.up()
  const closed = await ys()
  expect(closed[0]).toBe(after[0])
  expect((closed[1] - after[1]) * scale * 1.25).toBeCloseTo(-53, 0)
  await p.mouse.move(left + 70, lower)
  await expect(line).toHaveCount(0)
  await p.keyboard.press(mod + '+z')
  await expect.poll(ys).toEqual(after)
  await d.restart()
  expect(await ys()).toEqual(after)
})

test('Easel spacing respects the title, tool changes and the top of the page', async ({
  desktop: d,
}) => {
  const { p, canvas, title, tool, frame } = await easel(d)
  await title.press('Enter')
  const paper = await rect(canvas)
  const x = paper.x + 17,
    y = paper.y + 15
  const line = p.locator('.easel-spacing')
  await tool('Freehand').click()
  await p.mouse.move(x, y)
  await expect(line).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(line).toHaveAttribute('data-count', '1', { timeout: 3000 })
  await p.keyboard.down('Space')
  await expect(line).toHaveCount(0)
  await p.keyboard.up('Space')
  await expect(line).toHaveAttribute('data-count', '1')
  const first = await rect(title)
  await p.mouse.down()
  await p.mouse.move(x, y + 47, { steps: 3 })
  await p.mouse.up()
  await expect(frame).toHaveCount(0)
  await expect.poll(async () => (await rect(title)).y - first.y).toBeCloseTo(47, 0)
  await p.mouse.move(x, y + 47)
  await p.mouse.down()
  await p.mouse.move(x, y - 80, { steps: 5 })
  await p.mouse.up()
  await expect.poll(async () => (await rect(title)).y).toBeCloseTo(paper.y, 0)
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await rect(title)).y - first.y).toBeCloseTo(47, 0)
})

test('Home returns a zoomed Easel to its title without nudging the selected object', async ({
  desktop: d,
}) => {
  const { p, canvas, title, frame, tool } = await easel(d)
  const paper = p.locator('.easel-scroll')
  const position = () => paper.evaluate((el) => [el.scrollLeft, el.scrollTop])
  await title.fill('Return to Rome')
  await title.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Home')
  await title.press(process.platform === 'darwin' ? 'Meta+Shift+ArrowDown' : 'Shift+End')
  await expect(title).toBeFocused()
  expect(
    await title.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
  ).toEqual([0, 14])
  await title.press('Enter')
  await tool('Rectangle').click()
  await canvas.click({ position: { x: 268, y: 233 } })
  await expect(frame).toHaveClass(/rectangle/)
  await expect.poll(async () => (await current(d)).objects).toHaveLength(1)
  const original = (await current(d)).objects[0]
  const width = (await rect(frame)).width
  await applicationAction(d, 'zoomIn')
  await expect.poll(async () => (await rect(frame)).width).toBeCloseTo(width * 1.25, 0)
  await canvas.focus()
  await paper.evaluate((el) => el.scrollTo(125, 786))
  await expect.poll(position).toEqual([125, 786])
  await p.keyboard.press('Home')
  await expect.poll(position).toEqual([0, 0])
  await expect(title).toBeInViewport()
  await p.keyboard.press('End')
  const bottom = await paper.evaluate((el) => el.scrollHeight - el.clientHeight)
  await expect.poll(position).toEqual([0, bottom])
  await p.keyboard.press('Meta+ArrowUp')
  await expect.poll(position).toEqual([0, 0])
  await p.keyboard.press('Meta+ArrowDown')
  await expect.poll(position).toEqual([0, bottom])
  await p.keyboard.press('Home')
  await expect.poll(position).toEqual([0, 0])
  expect((await current(d)).objects[0]).toEqual(original)
  await p.keyboard.press('ArrowDown')
  await expect.poll(async () => (await current(d)).objects[0].y).toBe(original.y + 1)
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await current(d)).objects[0]).toEqual(original)
})
