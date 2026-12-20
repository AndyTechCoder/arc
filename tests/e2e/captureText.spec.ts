import { test, expect, mod, type Desktop } from './browser'

async function editorOnBlue(d: Desktop) {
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
  await p.mouse.move(field.x + 23, field.y + 46)
  await p.mouse.down()
  await p.mouse.move(field.x + 703, field.y + 396, { steps: 6 })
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
