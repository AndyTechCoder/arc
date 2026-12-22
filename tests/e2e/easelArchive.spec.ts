import { readFile, writeFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { test, expect, mod, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

async function choose(d: Desktop, file: string, out: string) {
  await d.app.evaluate(
    ({ dialog }, { file, out }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: out })
    },
    { file, out },
  )
  await applicationAction(d, 'importEasels')
}
async function picture(d: Desktop) {
  const raw = await d.page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 230
    c.height = 200
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#247366'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = '#eee4e3'
    ctx.fillRect(22, 28, 110, 115)
    return c.toDataURL().split(',')[1]
  })
  return Buffer.from(raw, 'base64')
}
function board(url: string) {
  return {
    title: 'Venice in May',
    palette: 'vibrant',
    objects: [
      {
        frame: { x: 0.053, y: 0.052, width: 0.894, height: 0.029 },
        zIndex: 1,
        content: { type: 'text', string: 'Venice in May', paragraphStyle: 'h2', fontFamily: 'clean' },
      },
      {
        frame: { x: 0.1, y: 0.13, width: 0.345, height: 0.3 },
        zIndex: 2,
        content: { type: 'image', src: 'images/postcard.png', altText: 'Postcard' },
      },
      {
        frame: { x: 0.5, y: 0.2, width: 0.25, height: 0.25 },
        zIndex: 3,
        content: { type: 'shape', kind: 'circle', color: 'red' },
      },
      {
        frame: { x: 0.4, y: 0.52, width: 0.28, height: 0.06 },
        zIndex: 4,
        content: { type: 'text', string: 'Maps and places', paragraphStyle: 'h2', fontFamily: 'fancy' },
      },
      {
        frame: { x: 0.15, y: 0.9, width: 0.4, height: 0.32 },
        zIndex: 5,
        content: {
          type: 'link',
          source: url,
          title: 'Local guide',
          image: { src: 'images/postcard.png' },
        },
      },
    ],
  }
}
async function saved(d: Desktop) {
  return Object.values((await d.snapshot()).docs).filter((doc) => doc.type === 'easel')
}

test('import an Arc ZIP, edit a shape, export its images and reopen with independent local references', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const input = join(d.profile, 'Arc Easels.zip'),
    out = join(d.profile, 'Portable.zip')
  await writeFile(
    input,
    zipSync({
      'Trip/index.html': strToU8('<script>throw Error("unsafe")</script>'),
      'Trip/Venice in May/easel.json': strToU8(JSON.stringify(board(d.url + 'next'))),
      'Trip/Venice in May/images/postcard.png': await picture(d),
      'Trip/EaselExportViewer.js': strToU8('throw Error("never execute this")'),
    }),
  )
  await choose(d, input, out)
  await expect(p.getByRole('status')).toHaveText('1 Easel imported')
  await expect(p.locator('.document-tile')).toHaveCount(1)
  const original = (await saved(d))[0]
  expect(original.titleFrame?.width).toBe(894)
  expect(original.objects.map((o) => o.kind)).toEqual(['image', 'ellipse', 'text', 'link'])
  expect(original.objects[0].href).toMatch(/^arc-media:\/\//)
  expect(original.objects[3].image).toBe(original.objects[0].href)
  expect(original.objects[3].text).toBe('Local guide')
  const tile = p.locator('.document-tile')
  await pick(d, tile, ['Open in Tab'])
  const canvas = p.getByLabel('Easel canvas')
  await expect(canvas).toBeVisible()
  const width = (await canvas.boundingBox())!.width
  await canvas.click({ position: { x: width * 0.6, y: width * 0.33 } })
  const blue = p.getByLabel('Drawing Color').getByLabel('Dark Blue')
  await blue.click()
  await expect(blue).toHaveAttribute('aria-pressed', 'true')
  await d.snap(info.outputPath('easel-imported.png'))
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Easels', exact: true }).click()
  await p.getByText('Export All Easels', { exact: true }).click()
  await expect(p.getByRole('status')).toHaveText('Easels exported')
  const files = unzipSync(await readFile(out))
  expect(files['Easel-1/images/1.png'].length).toBeGreaterThan(100)
  const json = strFromU8(files['Easel-1/easel.json'])
  expect(json).not.toContain('arc-media://')
  expect(json).not.toContain(original.profileId)
  expect(JSON.parse(json).objects[1].content.color).toBe('darkBlue')
  expect(strFromU8(files['Easel-1/index.html'])).toContain(d.url + 'next')
  await choose(d, out, out)
  await expect.poll(async () => (await saved(d)).length).toBe(2)
  await d.restart()
  const docs = await saved(d)
  expect(docs).toHaveLength(2)
  const restored = docs.find((doc) => doc.id !== original.id)!
  expect(restored.objects[0].href).toMatch(/^arc-media:\/\//)
  expect(restored.objects[0].href).not.toBe(original.objects[0].href)
  expect(restored.objects[1].shade).toBe('darkBlue')
  expect(restored.objects[3].href).toBe(d.url + 'next')
  expect(restored.objects[0].alt).toBe('Postcard')
})

test('a standalone easel.json imports only regular local artwork and never follows image symlinks', async ({
  desktop: d,
}) => {
  await d.skip()
  const data = board(d.url)
  const folder = join(d.profile, 'folder')
  await mkdir(join(folder, 'images'), { recursive: true })
  const png = await picture(d)
  const file = join(folder, 'easel.json')
  await writeFile(file, JSON.stringify(data))
  const image = join(folder, 'images', 'postcard.png')
  await writeFile(image, png)
  await choose(d, file, '')
  await expect(d.page.getByRole('status')).toHaveText('1 Easel imported')
  expect((await saved(d))[0].objects[0].href).toMatch(/^arc-media:\/\//)
  const next = join(d.profile, 'second')
  await mkdir(join(next, 'images'), { recursive: true })
  const redirected = join(next, 'easel.json')
  await writeFile(redirected, JSON.stringify({ ...data, title: 'Other' }))
  await symlink(image, join(next, 'images', 'postcard.png'))
  await choose(d, redirected, '')
  await expect(d.page.getByRole('status')).toHaveText(/missing/)
  const doc = (await saved(d)).find((o) => o.title === 'Other')!
  expect(doc.objects.find((o) => o.kind === 'image')?.href).toBeUndefined()
  expect(doc.objects.find((o) => o.kind === 'link')?.image).toBeUndefined()
})
test('formatted Easel text stays editable with headings, numbered items and links in both exports', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const input = join(d.profile, 'Arc.zip'),
    out = join(d.profile, 'Travel.zip')
  const text = '📍 Weekend in Rome\nVisit the gardens\nExplore the city\nSee the itinerary'
  const span = (type: string, word: string, attrs = {}) => ({
    type,
    location: text.indexOf(word),
    length: word.length,
    ...attrs,
  })
  const formats = [
    span('h1', 'Weekend'),
    span('orderedList', 'Visit'),
    span('orderedList', 'Explore'),
    span('bold', 'gardens'),
    span('italic', 'city'),
    span('link', 'itinerary', { url: d.url + 'next' }),
  ]
  const title = 'Rome'
  const objects = [
    {
      frame: { x: 0.16, y: 0.2, width: 0.56, height: 0.4 },
      zIndex: 0,
      content: { type: 'richText', text, formats },
    },
  ]
  await writeFile(input, zipSync({ 'Trip/easel.json': strToU8(JSON.stringify({ title, objects })) }))
  await choose(d, input, out)
  await expect(p.getByRole('status')).toHaveText('1 Easel imported')
  const item = async () => (await saved(d))[0].objects[0]
  expect((await item()).formats).toEqual(formats)
  await pick(d, p.locator('.document-tile'), ['Open in Tab'])
  const canvas = p.getByLabel('Easel canvas')
  await expect(canvas).toBeVisible()
  const width = (await canvas.boundingBox())!.width
  await d.snap(info.outputPath('rich-text.png'))
  await canvas.dblclick({ position: { x: width * 0.34, y: width * 0.225 } })
  const editor = p.getByRole('textbox', { name: 'Easel text' })
  await expect(editor).toBeFocused()
  expect(await editor.textContent()).toEqual(text)
  await expect(editor.locator('[data-marker]')).toHaveCount(2)
  await expect(editor.getByText('gardens', { exact: true })).toHaveCSS('font-weight', '700')
  await expect(editor.getByText('city', { exact: true })).toHaveCSS('font-style', 'italic')
  // Type a whole new paragraph, undo the typing session, then edit a
  // styled word and follow its new geometry through export and restart.
  await editor.locator('[title]').evaluate((node) => {
    const s = window.getSelection()!
    s.selectAllChildren(node)
    s.collapseToEnd()
  })
  await editor.press('Enter')
  await p.keyboard.insertText('Train 🛤')
  await expect.poll(async () => (await item()).text).toBe(text + '\nTrain 🛤')
  await editor.press(mod + '+z')
  await expect.poll(async () => (await item()).text).toBe(text)
  await expect(editor).toHaveCount(0)
  await canvas.dblclick({ position: { x: width * 0.236, y: width * 0.232 } })
  await expect(editor).toBeFocused()
  expect(await p.evaluate(() => window.getSelection()?.toString())).toBe('Weekend')
  const word = editor.getByText('city', { exact: true })
  await word.evaluate((el) => window.getSelection()!.selectAllChildren(el))
  await editor.press(mod + '+u')
  await expect(word).toHaveCSS('text-decoration-line', 'underline')
  await p.keyboard.type('town')
  await expect.poll(async () => (await item()).text).toBe(text.replace('city', 'town'))
  await expect(editor.getByText('town', { exact: true })).toHaveCSS('font-style', 'italic')
  const link = editor.locator('[title]')
  await expect(link).toHaveText('itinerary')
  const rect = (await link.boundingBox())!
  await d.snap(info.outputPath('rich-text-edit.png'))
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)
  await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(canvas).toHaveAttribute('title', d.url + 'next')
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Easels', exact: true }).click()
  await p.getByText('Export All Easels', { exact: true }).click()
  await expect(p.getByRole('status')).toHaveText('Easels exported')
  const files = unzipSync(await readFile(out))
  expect(strFromU8(files['Easel-1/index.html'])).toContain(d.url + 'next')
  const rich = JSON.parse(strFromU8(files['Easel-1/easel.json'])).objects[0].content
  expect(rich.type).toBe('richText')
  expect(rich.text).toBe(text.replace('city', 'town'))
  expect(rich.formats).toEqual((await item()).formats)
  await choose(d, out, out)
  await expect.poll(async () => (await saved(d)).length).toBe(2)
  await d.restart()
  const docs = await saved(d)
  for (const doc of docs) expect(doc.objects[0].formats).toEqual(rich.formats)
})
