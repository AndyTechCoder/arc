import { pick } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'

async function editorOnBlue(d: Desktop, tall = false) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    `document.body.replaceChildren();document.documentElement.style.background="#4d82b0";document.body.style.background="#4d82b0";true`,
  )
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const field = (await p.locator('.capture-field').boundingBox())!
  await p.mouse.move(field.x + 23, field.y + (tall ? 6 : 46))
  await p.mouse.down()
  await p.mouse.move(field.x + 703, field.y + (tall ? field.height - 6 : 396), { steps: 6 })
  await p.mouse.up()
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  await menu.getByText('Edit', { exact: true }).click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  const canvas = editor.locator('canvas')
  await expect(canvas).toBeFocused()
  const art = (await canvas.boundingBox())!
  const note = editor.getByLabel('Annotation', { exact: true })
  const frame = editor.locator('.easel-frame.text')
  return { p, editor, canvas, art, note, frame }
}

test('captions keep a continuous rounded background across unequal rows and cycle faces while editing', async ({
  desktop: d,
}, info) => {
  const { p, editor, canvas, art, note, frame } = await editorOnBlue(d)
  await canvas.click({ position: { x: 85, y: 59 } })
  await expect(note).toBeFocused()
  await expect(note).toHaveValue('Start typing to enter text')
  expect(await note.boundingBox()).toMatchObject({ width: 287, height: 34 })
  expect(await note.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  expect(
    await note.evaluate(
      (el: HTMLTextAreaElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  ).toBe(true)
  await d.snap(info.outputPath('capture-type-selected.png'))
  await note.pressSequentially('The Botanical Garden')
  await note.press('Shift+Enter')
  await note.pressSequentially('Rome')
  await expect(note).toHaveValue('The Botanical Garden\nRome')
  const font = editor.getByRole('group', { name: 'Text style' })
  expect(await font.boundingBox()).toMatchObject({ width: 36, height: 80 })
  const face = font.getByLabel('Typeface')
  await expect(note).toHaveCSS('font-size', '24px')
  await face.click()
  await expect(note).toBeFocused()
  await expect(note).toHaveCSS('font-family', /Garamond/)
  await d.snap(info.outputPath('capture-fancy.png'))
  await face.click()
  await expect(note).toHaveCSS('font-weight', '900')
  await face.click()
  await expect(note).toHaveCSS('font-weight', '750')
  const initial = (await note.boundingBox())!
  await font.getByLabel('Increase text size').click()
  await expect(note).toHaveCSS('font-size', '44px')
  expect((await note.boundingBox())!.width).toBeGreaterThan(initial.width * 1.7)
  await font.getByLabel('Decrease text size').click()
  await expect(note).toHaveCSS('font-size', '24px')
  await note.press('Enter')
  await expect(note).toHaveCount(0)
  const bounds = (await frame.boundingBox())!
  expect(bounds.height).toBe(62)
  const box = {
    x: bounds.x - art.x,
    y: bounds.y - art.y,
    width: bounds.width,
    height: bounds.height,
    artWidth: art.width,
  }
  await d.snap(info.outputPath('capture-caption.png'))
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  const image = p.getByAltText('Selected area')
  const pixels = await image.evaluate(async (el: HTMLImageElement, box) => {
    await el.decode()
    const out = document.createElement('canvas')
    out.width = el.naturalWidth
    out.height = el.naturalHeight
    const scale = out.width / box.artWidth
    const ctx = out.getContext('2d')!
    ctx.drawImage(el, 0, 0)
    const data = ctx.getImageData(0, 0, out.width, out.height).data
    function sample(x: number, y: number) {
      const index =
        (Math.floor((box.y + y) * scale) * out.width + Math.floor((box.x + box.width / 2 + x) * scale)) *
        4
      return data[index] + data[index + 1] + data[index + 2]
    }
    const counts = (y: number) => Array.from({ length: 200 }, (_, i) => sample(i - 100, y))
    return {
      shoulder: sample(80, 27),
      outside: sample(80, 48),
      joint: sample(0, 31),
      below: sample(0, 61),
      white: counts(18).filter((v) => v > 700).length,
      black: counts(18).filter((v) => v < 25).length,
    }
  }, box)
  expect(pixels.shoulder).toBeLessThan(30)
  expect(pixels.joint).toBeLessThan(30)
  expect(pixels.outside).toBeGreaterThan(300)
  expect(pixels.below).toBeGreaterThan(300)
  expect(pixels.white).toBeGreaterThan(8)
  expect(pixels.black).toBeGreaterThan(20)
})

test('dragging defines a text wrap width, blank labels vanish, and Escape stays in the editor', async ({
  desktop: d,
}) => {
  const { p, art, editor, frame, note, canvas } = await editorOnBlue(d)
  await p.mouse.move(art.x + 96, art.y + 44)
  await p.mouse.down()
  await p.mouse.move(art.x + 278, art.y + 74, { steps: 5 })
  await p.mouse.up()
  await expect(note).toBeFocused()
  expect((await note.boundingBox())!.width).toBe(182)
  await note.fill('A long caption with three garden trees')
  expect((await note.boundingBox())!.height).toBeGreaterThan(62)
  await note.press('Escape')
  await expect(note).toBeVisible()
  await note.fill('')
  await note.press('Enter')
  await expect(frame).toHaveCount(0)
  await p.keyboard.press('t')
  await canvas.click({ position: { x: 158, y: 124 } })
  await expect(note).toBeVisible()
  await note.press('Enter')
  await expect(frame).toHaveCount(0)
  await expect(editor).toBeVisible()
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
})

test('native Capture menus move layers in either direction, delete and duplicate without flattening captions', async ({
  desktop: d,
}, info) => {
  const { p, editor, canvas, frame, note } = await editorOnBlue(d)
  const menu = (x: number, y: number, action: string) =>
    pick(d, () => canvas.click({ position: { x, y }, button: 'right' }), [action])
  await editor.getByLabel('Rectangle', { exact: true }).click()
  await canvas.click({ position: { x: 224, y: 142 } })
  const tone = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      const scale = c.width / c.getBoundingClientRect().width
      const [red, green] = c
        .getContext('2d')!
        .getImageData(Math.floor(250 * scale), Math.floor(139 * scale), 1, 1).data
      return green > red ? 'green' : 'red'
    })
  await expect.poll(tone).toBe('green')
  await editor.getByLabel('Ellipse', { exact: true }).click()
  await canvas.click({ position: { x: 317, y: 142 } })
  await expect.poll(tone).toBe('red')
  const colors = editor.getByRole('group', { name: 'Drawing Color' })
  const discs = colors.getByRole('button')
  await expect(discs).toHaveCount(11)
  await expect(discs.nth(3)).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(20, 20)
  await d.snap(info.outputPath('capture-tools.png'))
  await expect.poll(async () => await colors.boundingBox()).toMatchObject({ width: 182, height: 71 })
  const first = (await discs.first().boundingBox())!
  const seventh = (await discs.nth(6).boundingBox())!
  expect([seventh.x - first.x, seventh.y - first.y]).toEqual([13, 26])
  await menu(331, 141, 'Send to Back')
  await expect.poll(tone).toBe('green')
  await menu(370, 150, 'Bring to Front')
  await expect.poll(tone).toBe('red')
  await menu(320, 153, 'Delete')
  await expect.poll(tone).toBe('green')
  await p.keyboard.press(mod + '+z')
  await expect.poll(tone).toBe('red')
  await d.app.evaluate(async ({ clipboard }) => clipboard.writeText('Meet me at noon'))
  await menu(502, 60, 'Paste')
  await expect(frame).toBeVisible()
  const start = (await frame.boundingBox())!
  await menu(500, 58, 'Duplicate')
  await expect.poll(async () => (await frame.boundingBox())?.x).toBe(start.x + 24)
  await p.keyboard.press('Enter')
  await expect(note).toHaveValue('Meet me at noon')
  await note.fill('Half past twelve')
  await note.press('Enter')
  await p.keyboard.press(mod + '+x')
  await expect(frame).toHaveCount(0)
  expect(await d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Half past twelve')
  await p.keyboard.press(mod + '+v')
  await expect(frame).toBeVisible()
  await expect(canvas).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(note).toHaveValue('Half past twelve')
  await note.press('Enter')
  await p.keyboard.press(mod + '+d')
  await expect.poll(async () => (await frame.boundingBox())?.y).toBe(start.y + 72)
  await p.keyboard.press('Backspace')
  await expect(frame).toHaveCount(0)
})

test('copying an arrow puts the full wings on the clipboard while this Capture alone retains editable points', async ({
  desktop: d,
}) => {
  const { p, editor, canvas } = await editorOnBlue(d)
  const frame = editor.locator('.easel-frame.arrow')
  const { x, y } = (await canvas.boundingBox())!
  await p.keyboard.press('a')
  await p.mouse.move(x + 90, y + 92)
  await p.mouse.down()
  await p.mouse.move(x + 280, y + 92, { steps: 6 })
  await p.mouse.up()
  await expect(frame).toBeVisible()
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('Previous content'))
  await p.keyboard.press(mod + '+c')
  const read = () =>
    d.app.evaluate(async ({ clipboard, nativeImage }) => {
      const item = (await clipboard.read())[0]
      if (!item?.types.includes('image/png')) return 0
      const png = await item.getType('image/png')
      const out = nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer()))
      return out.getSize().height
    })
  await expect.poll(read).toBeGreaterThan(90)
  const old = (await frame.boundingBox())!
  await p.keyboard.press(mod + '+v')
  await expect.poll(async () => (await frame.boundingBox())?.y).toBe(old.y + 24)
  await pick(d, () => canvas.click({ position: { x: 180, y: 116 }, button: 'right' }), ['Cut'])
  await expect(frame).toHaveCount(0)
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await p.getByRole('menu', { name: 'Capture actions' }).getByText('Edit', { exact: true }).click()
  await expect(canvas).toBeFocused()
  await p.keyboard.press(mod + '+v')
  await expect(frame).toBeVisible()
  await expect(editor.locator('.easel-frame.image')).toHaveCount(0)
  // A regular PNG with the same pixels is an image, not a drawing.
  await d.app.evaluate(async ({ clipboard, ClipboardItem }) => {
    const file = await (await clipboard.read())[0].getType('image/png')
    await clipboard.write([new ClipboardItem({ 'image/png': file })])
  })
  await p.keyboard.press(mod + '+v')
  await expect(editor.locator('.easel-frame.image')).toBeVisible()
})

test('Capture previews a shape as an outline, traces individual strokes and never saves the blue edges', async ({
  desktop: d,
}, info) => {
  const { p, canvas, editor, art } = await editorOnBlue(d)
  const move = (x: number, y: number) => p.mouse.move(art.x + x, art.y + y)
  const line = (x: number, y: number) =>
    canvas.evaluate(
      (el: HTMLCanvasElement, { x, y }) => {
        const scale = el.width / el.getBoundingClientRect().width
        const pixels = el
          .getContext('2d')!
          .getImageData(Math.floor(x * scale), Math.round((y - 4) * scale), 1, Math.round(8 * scale))
        return [...pixels.data]
      },
      { x, y },
    )
  await p.keyboard.press('r')
  const paper = await line(106, 80)
  await move(43, 40)
  await p.mouse.down()
  await move(192, 139)
  await expect.poll(() => line(106, 40)).not.toEqual(paper)
  expect(await line(106, 80)).toEqual(paper)
  await p.mouse.up()
  await expect.poll(() => line(106, 80)).not.toEqual(paper)
  await p.keyboard.press('a')
  await move(315, 143)
  await p.mouse.down()
  await move(546, 143)
  await p.mouse.up()
  await canvas.click({ position: { x: 50, y: 207 } })
  const stroke = await line(430, 143)
  const edge = await line(106, 40)
  await move(106, 80)
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await expect.poll(() => line(106, 40)).not.toEqual(edge)
  expect(await line(430, 143)).toEqual(stroke)
  await move(430, 143)
  await expect.poll(() => line(430, 143)).not.toEqual(stroke)
  expect(await line(106, 40)).toEqual(edge)
  await expect(editor.locator('.easel-frame')).toHaveCount(0)
  await d.snap(info.outputPath('capture-hover.png'))
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  const exported = await p
    .getByAltText('Selected area')
    .evaluate(async (el: HTMLImageElement, width) => {
      await el.decode()
      const out = document.createElement('canvas')
      out.width = el.naturalWidth
      out.height = el.naturalHeight
      const scale = out.width / width
      const ctx = out.getContext('2d')!
      ctx.drawImage(el, 0, 0)
      return [
        ...ctx.getImageData(Math.floor(430 * scale), Math.round(139 * scale), 1, Math.round(8 * scale))
          .data,
      ]
    }, art.width)
  expect(exported).toEqual(stroke)
})

test('drawing colors flip below a top line and leave the Capture tools clickable on a tall selection', async ({
  desktop: d,
}, info) => {
  const { p, editor, art } = await editorOnBlue(d, true)
  const bar = editor.getByRole('toolbar', { name: 'Capture tools' })
  const colors = editor.getByRole('group', { name: 'Drawing Color' })
  const draw = async (label: string, bottom: number) => {
    await bar.getByLabel(label, { exact: true }).click()
    await p.mouse.move(art.x + 36, art.y + 11)
    await p.mouse.down()
    await p.mouse.move(art.x + 198, art.y + bottom, { steps: 9 })
    await p.mouse.up()
    await expect(colors).toBeVisible()
    await expect(colors).toBeInViewport({ ratio: 1 })
    await expect(colors.getByRole('button')).toHaveCount(11)
  }
  await draw('Arrow', 14)
  const frame = (await editor.locator('.easel-frame.arrow').boundingBox())!
  expect((await colors.boundingBox())!.y).toBeGreaterThan(frame.y + frame.height)
  await colors.getByLabel('Pink').click()
  await expect(colors.getByLabel('Pink')).toHaveAttribute('aria-pressed', 'true')
  await draw('Rectangle', art.height - 12)
  await p.mouse.move(30, 40)
  await d.snap(info.outputPath('capture-tall.png'))
  const a = (await colors.boundingBox())!
  const b = (await bar.boundingBox())!
  expect(
    a.y + a.height <= b.y || b.y + b.height <= a.y || a.x + a.width <= b.x || b.x + b.width <= a.x,
    JSON.stringify({ a, b }),
  ).toBe(true)
  await colors.getByLabel('Pink').click()
  await bar.getByLabel('Ellipse', { exact: true }).click()
  await expect(colors).toHaveCount(0)
})

test('resizing a Capture keeps the draft, its original pixels and Undo through a second Edit', async ({
  desktop: d,
}, info) => {
  const { p, editor, canvas, art, note, frame } = await editorOnBlue(d)
  const main = await d.app.browserWindow(p)
  const image = p.getByAltText('Selected area')
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  const original = await image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])
  await canvas.click({ position: { x: 217, y: 105 } })
  await note.fill('Orto Botanico')
  const start = (await note.boundingBox())!
  const resize = async (w: number, h: number) => {
    await main.evaluate((win, { w, h }) => win.setContentSize(w, h), { w, h })
    await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([w, h])
  }
  await resize(700, 452)
  await expect(note).toBeFocused()
  await expect(note).toHaveValue('Orto Botanico')
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBeLessThan(art.width - 12)
  const small = (await canvas.boundingBox())!
  const scaled = (await note.boundingBox())!
  const zoom = small.width / art.width
  expect(Math.abs(scaled.width - start.width * zoom)).toBeLessThan(0.25)
  expect(Math.abs(scaled.x - small.x - (start.x - art.x) * zoom)).toBeLessThan(0.25)
  await expect(editor.getByRole('toolbar')).toBeInViewport({ ratio: 1 })
  await note.press('End')
  await note.pressSequentially(' di Roma')
  await note.press('Enter')
  await expect(frame).toBeVisible()
  await d.snap(info.outputPath('capture-resized.png'))
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await expect(menu).toBeVisible()
  await expect(image).toBeInViewport({ ratio: 1 })
  const result = async () =>
    image.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      return { size: [img.naturalWidth, img.naturalHeight], png: img.src }
    })
  const edited = await result()
  expect(edited.size).toEqual(original)
  await resize(875, 560)
  await expect(menu).toBeVisible()
  await menu.getByText('Edit', { exact: true }).click()
  await expect(canvas).toBeFocused()
  await p.keyboard.press(mod + '+z')
  await p.keyboard.press(mod + '+Shift+z')
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  const reopened = await result()
  expect(reopened.size).toEqual(original)
  expect(reopened.png === edited.png).toBe(true)
  await menu.getByText('Edit', { exact: true }).click()
  await expect(canvas).toBeFocused()
  await resize(1024, 640)
  await expect.poll(() => canvas.boundingBox()).toEqual(art)
  await editor.getByRole('button', { name: 'Pointer' }).click()
  await p.mouse.dblclick(start.x + start.width / 2, start.y + start.height / 2)
  await expect(note).toHaveValue('Orto Botanico di Roma')
  await main.dispose()
})

test('closing Edit after resize flies back to the fitted Capture without replaying the entrance', async ({
  desktop: d,
}) => {
  const { p, editor, canvas } = await editorOnBlue(d)
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const main = await d.app.browserWindow(p)
  await p.getByRole('menu', { name: 'Capture actions' }).getByText('Edit', { exact: true }).click()
  await expect(canvas).toBeFocused()
  const card = editor.locator('.capture-edit-card')
  await card.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
  })
  await main.evaluate((w) => w.setContentSize(719, 480))
  await main.dispose()
  await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([719, 480])
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBeLessThan(640)
  const lens = (await p.locator('.cap-lens').boundingBox())!
  const rest = (await card.boundingBox())!
  // The opening motion is complete. Pause just the next card movement
  // so both endpoints of the return path can be checked on a busy Mac.
  await card.evaluate((el) => {
    const animate = el.animate.bind(el)
    el.animate = (frames, timing) => {
      const a = animate(frames, timing)
      a.pause()
      a.currentTime = 0
      return a
    }
  })
  await p.keyboard.press(mod + '+Enter')
  const end = await card.evaluate((el) => {
    const a = el.getAnimations()[0]
    const read = () => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }
    const first = read()
    a.currentTime = Number(a.effect!.getTiming().duration) - 0.01
    const last = read()
    a.finish()
    return { first, last }
  })
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(end.first[key]).toBeCloseTo(rest[key], 1)
    expect(end.last[key]).toBeCloseTo(lens[key], 1)
  }
  await expect(editor).toHaveCount(0)
})
