import { readFile, writeFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { test, expect, mod, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { movieFixture } from './movieFixture'

async function choose(d: Desktop, file: string | string[], out: string) {
  await d.app.evaluate(
    ({ dialog }, { file, out }) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: Array.isArray(file) ? file : [file],
      })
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

test('Arc browser cards stay offline until chosen, obey overlays and leave no running page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  let traffic = 0
  const server = createServer((req, res) => {
    if (req.url === '/site') traffic++
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    res.end(`<!doctype html><meta charset="utf-8"><title>Booking times</title>
      <style>body{margin:0;background:#f5eddd;color:#33372b;font:18px Georgia}button{width:180px;height:60px;border:0;background:#355847;color:white;font:16px Georgia}h1{padding:10px 24px;font-weight:400}</style>
      <button onclick="this.textContent='Sunday';document.body.style.background='#cee0d2'">Next Day</button>
      <h1>Garden tours in May</h1>
      <script>window.open('${d.url}popup');</script>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/site'
  const findSite = () =>
    d.app.evaluate(({ webContents, BaseWindow, WebContentsView }, url) => {
      const site = webContents.getAllWebContents().find((w) => w.getURL() === url)
      if (!site) return null
      const view = BaseWindow.getAllWindows()
        .flatMap((w) => w.contentView.children)
        .find((v) => v instanceof WebContentsView && v.webContents.id === site.id)
      return {
        visible: view?.getVisible(),
        persistent: site.session.isPersistent(),
        name: site.getTitle(),
        muted: site.isAudioMuted(),
        rect: view?.getBounds(),
      }
    }, url)
  try {
    const input = join(d.profile, 'Two cards.json')
    const objects = [
      {
        frame: { x: 0.08, y: 0.08, width: 0.46, height: 0.33 },
        content: { type: 'browser', url, title: 'Garden visits' },
      },
      {
        frame: { x: 0.56, y: 0.08, width: 0.38, height: 0.33 },
        content: {
          type: 'link',
          source: 'https://example.net/',
          title: 'Trailer',
          video: { url: 'https://vimeo.com/123456', size: { width: 640, height: 360 } },
        },
      },
    ]
    await writeFile(input, JSON.stringify({ title: 'Trips', titleFrame: null, objects }))
    await choose(d, input, '')
    await expect(p.getByRole('status')).toHaveText('1 Easel imported')
    await pick(d, p.locator('.document-tile'), ['Open in Tab'])
    const button = p.getByRole('button', { name: /Browse in Easel · 127/ })
    await expect(button).toBeVisible()
    await expect(p.getByRole('button', { name: /Play Video · player.vimeo.com/ })).toBeVisible()
    await d.snap(info.outputPath('browser-cards.png'))
    const doc = (await saved(d))[0]
    const before = (await d.snapshot()).spaces[0].today.length
    const invalid = await p.evaluate(
      ({ doc, item }) =>
        window.arc.request('easelPreview', {
          op: 'open',
          doc,
          item,
          target: 'https://example.invalid/',
        }),
      { doc: doc.id, item: doc.objects[0].id },
    )
    expect(invalid).toBeUndefined()
    expect(traffic).toBe(0)
    await button.click()
    const preview = p.locator('.easel-preview-site')
    await expect(preview).toHaveAttribute('data-status', 'ready')
    await expect
      .poll(findSite)
      .toMatchObject({ name: 'Booking times', persistent: false, visible: true, muted: false })
    expect(traffic).toBe(1)
    expect((await d.snapshot()).spaces[0].today).toHaveLength(before)
    const native = (await findSite())!.rect!
    const screen = (await preview.boundingBox())!
    expect(Math.abs(native.x - screen.x) + Math.abs(native.y - screen.y)).toBeLessThan(2)
    expect(Math.abs(native.width - screen.width) + Math.abs(native.height - screen.height)).toBeLessThan(
      3,
    )
    const result = await d.app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      wc.focus()
      const xy = { x: 40, y: 25 }
      wc.sendInputEvent({ type: 'mouseMove', ...xy })
      wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...xy })
      wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...xy })
      return wc.executeJavaScript('[typeof window.arc,typeof window.require,typeof window.process]')
    }, url)
    expect(result).toEqual(['undefined', 'undefined', 'undefined'])
    const text = () =>
      d.app.evaluate(
        ({ webContents }, url) =>
          webContents
            .getAllWebContents()
            .find((w) => w.getURL() === url)
            ?.executeJavaScript('document.querySelector("button").textContent'),
        url,
      )
    await expect.poll(text).toBe('Sunday')
    await d.snap(info.outputPath('browsing-in-easel.png'))
    await applicationAction(d, 'newTab')
    await expect(p.locator('.command input')).toBeFocused()
    await expect.poll(findSite).toMatchObject({ visible: false, muted: true })
    await p.keyboard.press('Escape')
    await expect.poll(findSite).toMatchObject({ visible: true, muted: false })
    expect(await text()).toBe('Sunday')
    await p.getByRole('dialog', { name: 'Website' }).getByRole('button', { name: 'Reload' }).click()
    await expect.poll(() => traffic).toBe(2)
    await expect(preview).toHaveAttribute('data-status', 'ready')
    await expect.poll(text).toBe('Next Day')
    await d.app.evaluate(({ webContents }, url) => {
      const site = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      site.focus()
      site.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      site.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    }, url)
    await expect(preview).toHaveCount(0)
    await expect.poll(findSite).toBeNull()
    await applicationAction(d, 'dark')
    await expect(p.locator('.easel-night')).toBeVisible()
    await button.click()
    await expect.poll(findSite).toMatchObject({ visible: true })
    await d.snap(info.outputPath('browsing-dark.png'))
    await p.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
    await expect.poll(findSite).toBeNull()
    await p.locator('.side-row').filter({ hasText: 'Trips' }).first().click()
    await expect(button).toBeVisible()
    await expect(preview).toHaveCount(0)
    await d.restart()
    await expect(d.page.getByRole('button', { name: /Browse in Easel · 127/ })).toBeVisible()
    expect(traffic).toBe(3)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('a video opens the chosen player, plays inside the board and keeps the separate source link', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const movie = (await movieFixture()).toString('base64')
  // Only serve the player fixture in a new, temporary session. No
  // request is sent to a provider and Chromium decodes a real WebM.
  await d.app.evaluate(({ app }, clip) => {
    app.on('session-created', (ses) => {
      if (ses.isPersistent()) return
      ses.protocol.handle(
        'https',
        () =>
          new Response(
            '<!doctype html><meta charset="utf-8"><title>Spring movie</title><style>body{margin:0;background:#111}video{display:block;width:100%;height:100vh}</style>' +
              '<video title="Spring" muted loop onclick="this.play()" src="data:video/webm;base64,' +
              clip +
              `"></video><script>
                const video = document.querySelector('video')
                video.requestVideoFrameCallback(function frame(_, {presentedFrames, mediaTime}) {
                  if (!video.paused && presentedFrames >= 3 && mediaTime > 0) video.dataset.advanced = 'yes'
                  else video.requestVideoFrameCallback(frame)
                })
              </script>`,
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
    })
  }, movie)
  const input = join(d.profile, 'Movie.json')
  const video = { url: 'https://youtu.be/AbC1234-_5z?t=2m30s', size: { width: 160, height: 96 } }
  const objects = [
    {
      frame: { x: 0.16, y: 0.08, width: 0.62, height: 0.36 },
      content: { type: 'link', source: d.url + 'next', title: 'Spring', video },
    },
  ]
  await writeFile(input, JSON.stringify({ title: 'Movies', titleFrame: null, objects }))
  await choose(d, input, '')
  await pick(d, p.locator('.document-tile'), ['Open in Tab'])
  const play = p.getByRole('button', { name: /Play Video · www.youtube-nocookie.com/ })
  await expect(play).toBeVisible()
  const url = 'https://www.youtube-nocookie.com/embed/AbC1234-_5z?start=150'
  const player = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((s) => s.getURL() === url)
          ?.getTitle(),
      url,
    )
  expect(await player()).toBeUndefined()
  await play.click()
  const preview = p.locator('.easel-preview-site')
  await expect(preview).toHaveAttribute('data-status', 'ready')
  await expect.poll(player).toBe('Spring movie')
  const box = (await preview.boundingBox())!
  expect(Math.abs(box.width / box.height - 160 / 96)).toBeLessThan(0.03)
  const status = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((s) => s.getURL() === url)
          ?.executeJavaScript(
            '(()=>{const v=document.querySelector("video");return [v.videoWidth,v.videoHeight,v.paused,v.dataset.advanced === "yes"]})()',
          ),
      url,
    )
  await expect.poll(status).toEqual([160, 96, true, false])
  await d.app.evaluate(({ webContents }, url) => {
    const site = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    const xy = { x: 120, y: 80 }
    site.focus()
    site.sendInputEvent({ type: 'mouseMove', ...xy })
    site.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...xy })
    site.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...xy })
  }, url)
  // Chromium can decode four frames while still paused. Check for actual
  // presentation after input, reading the play state in the same sample.
  await expect.poll(status).toEqual([160, 96, false, true])
  await d.snap(info.outputPath('movie-in-easel.png'))
  await p
    .getByRole('dialog', { name: 'Video' })
    .getByRole('button', { name: 'Open Link in New Tab' })
    .click()
  await expect.poll(player).toBeUndefined()
  await d.ready('Italian Gardens')
  expect(await d.guest('location.href')).toBe(d.url + 'next')
})

function viewer(doc: unknown) {
  return (
    '<!doctype html><main id="easel"></main><script id="easel-data" type="application/json">' +
    JSON.stringify(doc) +
    '</script><script>window.arc.request("command",{id:"newTab"})</script>'
  )
}

test('an unzipped Arc collection reads each board once, recovers a viewer and skips linked folders', async ({
  desktop: d,
}) => {
  await d.skip()
  const folder = join(d.profile, 'Exported Easels')
  const png = await picture(d)
  const data = board(d.url)
  for (const name of ['One', 'Two', 'Three', 'Outside']) {
    const dir = name === 'Outside' ? join(d.profile, name) : join(folder, name)
    await mkdir(join(dir, 'images'), { recursive: true })
    await writeFile(join(dir, 'images', 'postcard.png'), png)
    await writeFile(join(dir, 'index.html'), viewer({ ...data, title: name + ' viewer' }))
  }
  await writeFile(
    join(folder, 'index.html'),
    '<ul><li data-created="1591182230" data-edited="1700000000" data-shared="true"><a class="row" href="Two/index.html">Two viewer</a></li></ul>',
  )
  await writeFile(join(folder, 'One', 'easel.json'), JSON.stringify({ ...data, title: 'One' }))
  await writeFile(join(folder, 'Two', 'easel.json'), '{')
  await symlink(join(d.profile, 'Outside'), join(folder, 'Alias'))
  await choose(d, folder, '')
  await expect(d.page.getByRole('status')).toHaveText('3 Easels imported · 2 recovered from HTML')
  await expect(d.page.locator('.document-tile')).toHaveCount(3)
  const docs = await saved(d)
  expect(docs.map((doc) => doc.title).sort()).toEqual(['One', 'Three viewer', 'Two viewer'])
  expect(docs.find((doc) => doc.title === 'Two viewer')).toMatchObject({
    created: 1591182230000,
    updated: 1700000000000,
    wasShared: true,
  })
  expect(docs.find((doc) => doc.title === 'One')?.wasShared).toBeUndefined()
  for (const doc of docs) {
    // These boards were renamed after adding their first heading. It
    // remains an independent text item, not the document title.
    expect(doc.objects[0]).toMatchObject({ kind: 'text', text: 'Venice in May' })
    const image = doc.objects.find((item) => item.kind === 'image')?.href
    expect(image).toMatch(/^arc-media:\/\//)
    expect(doc.objects.find((item) => item.kind === 'link')?.image).toBe(image)
  }
  await expect(d.page.getByRole('combobox')).toHaveCount(0)
})

test('a single exported HTML board restores editable contents and only its adjacent named artwork', async ({
  desktop: d,
}) => {
  await d.skip()
  const dir = join(d.profile, 'A saved page')
  await mkdir(join(dir, 'images'), { recursive: true })
  const file = join(dir, 'index.html')
  await writeFile(file, viewer(board(d.url)))
  await writeFile(join(dir, 'images', 'postcard.png'), await picture(d))
  await choose(d, file, '')
  await expect(d.page.getByRole('status')).toHaveText('1 Easel imported · 1 recovered from HTML')
  const [doc] = await saved(d)
  expect(doc.title).toBe('Venice in May')
  expect(doc.objects.map((o) => o.kind)).toEqual(['image', 'ellipse', 'text', 'link'])
  expect(doc.objects[0].href).toMatch(/^arc-media:\/\//)
  await d.page.locator('.document-tile').click()
  await expect(d.page.getByLabel('Easel canvas')).toBeVisible()
})

async function serveExport() {
  let visits = 0
  const files = new Map<string, Uint8Array>()
  const server = createServer((req, res) => {
    const path = req.url?.slice(1) ?? ''
    if (path === 'site') {
      visits++
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end('<title>Booking times</title><p>Open Monday</p>')
      return
    }
    const asset = files.get(path)
    if (!asset) {
      res.writeHead(404)
      res.end()
      return
    }
    const type = path.endsWith('.html')
      ? 'text/html'
      : path.endsWith('.woff2')
        ? 'font/woff2'
        : 'image/png'
    res.writeHead(200, { 'Content-Type': type })
    res.end(asset)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
  return {
    files,
    url,
    visits: () => visits,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

test('standalone Easel web pages contain editable pictures and selectable text but wait for a click before loading websites', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const source = await serveExport()
  try {
    const input = join(d.profile, 'Trip.zip')
    const out = join(d.profile, 'Trip.html')
    const doc = board(source.url + 'site')
    const literal = 'Maps </script><script>window.unwanted=true</script>'
    await writeFile(
      input,
      zipSync({
        'Trip/easel.json': strToU8(
          JSON.stringify({
            ...doc,
            objects: [
              ...doc.objects,
              {
                frame: { x: 0.5, y: 0.15, width: 0.45, height: 0.28 },
                content: { type: 'browser', url: source.url + 'site', title: 'Visit Venice' },
              },
              {
                frame: { x: 0.03, y: 0.65, width: 0.92, height: 0.1 },
                content: { type: 'text', string: literal },
              },
            ],
          }),
        ),
        'Trip/images/postcard.png': await picture(d),
      }),
    )
    await choose(d, input, out)
    await expect(d.page.locator('.document-tile')).toHaveCount(1)
    await pick(d, d.page.locator('.document-tile'), ['Export as Web Page…'])
    await expect
      .poll(async () => (await readFile(out, 'utf8').catch(() => '')).endsWith('</html>'))
      .toBe(true)
    source.files.set('Trip.html', await readFile(out))
    await choose(d, out, out)
    await expect.poll(async () => (await saved(d)).length).toBe(2)
    for (const copy of await saved(d)) {
      expect(copy.objects.find((i) => i.kind === 'image')?.href).toMatch(/^arc-media:\/\//)
      expect(copy.objects.some((i) => i.text === literal)).toBe(true)
    }
    await d.page.keyboard.press('Escape')
    await d.open(source.url + 'Trip.html')
    await d.ready('Venice in May')
    expect(await d.guest('document.body.innerText.includes(' + JSON.stringify(literal) + ')')).toBe(true)
    expect(await d.guest('typeof window.unwanted')).toBe('undefined')
    expect(
      await d.guest(`(()=>{
      const selection=getSelection()
      selection.selectAllChildren(document.querySelector('.text'))
      const text=selection.toString()
      selection.removeAllRanges()
      return text
    })()`),
    ).toBe('Venice in May')
    await expect.poll(() => d.guest('document.querySelector("main img").naturalWidth')).toBe(230)
    const frame = await d.guest<number[]>(
      '(()=>{const el=document.querySelector("main img").closest(".item"), box=el.getBoundingClientRect();return [box.x,box.y,box.width,box.height].map(n=>Math.round(n*1000/innerWidth))})()',
    )
    expect(frame).toEqual([100, 130, 345, 300])
    expect(await d.guest('document.querySelectorAll("iframe").length')).toBe(0)
    expect(source.visits()).toBe(0)
    await d.snap(info.outputPath('standalone-viewer.png'))
    await d.guest('document.querySelector("button.play").click()')
    await expect.poll(source.visits).toBe(1)
    expect(await d.guest('document.querySelector("iframe").src')).toBe(source.url + 'site')
    await d.guest('document.querySelector(".bar button").click()')
    expect(await d.guest('document.querySelectorAll("iframe").length')).toBe(0)
  } finally {
    source.close()
  }
})

test('the exported Easels gallery sorts and filters offline, and its viewer reads adjacent picture files', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const source = await serveExport()
  try {
    const input = join(d.profile, 'Multiple.zip')
    const out = join(d.profile, 'Gallery.zip')
    const data = board(source.url + 'site')
    await writeFile(
      input,
      zipSync({
        'A/easel.json': strToU8(
          JSON.stringify({ ...data, updated: 1700000000000, created: 1500000000000, shared: true }),
        ),
        'A/images/postcard.png': await picture(d),
        'B/easel.json': strToU8(
          JSON.stringify({
            title: 'Arrivals',
            objects: [],
            created: 1550000000000,
            updated: 1600000000000,
          }),
        ),
      }),
    )
    await choose(d, input, out)
    await expect(d.page.locator('.document-tile')).toHaveCount(2)
    await d.page.getByText('Export All Easels', { exact: true }).click()
    await expect(d.page.getByRole('status')).toHaveText('Easels exported')
    const archive = unzipSync(await readFile(out))
    for (const [key, value] of Object.entries(archive)) source.files.set(key, value)
    expect(strFromU8(archive['FONT-LICENSES.txt'])).toContain('SIL OPEN FONT LICENSE')
    expect(archive['README.md']).toBeTruthy()
    await d.page.keyboard.press('Escape')
    await d.open(source.url + 'index.html')
    await d.ready('My Easels')
    const rows = () =>
      d.guest('Array.from(document.querySelectorAll("li:not([hidden])"),item=>item.dataset.title)')
    const change = async (id: string, value: string) =>
      d.guest(
        '(()=>{const field=document.getElementById("' +
          id +
          '");field.value="' +
          value +
          '";field.dispatchEvent(new Event("change",{bubbles:true}))})()',
      )
    expect(await rows()).toEqual(['Venice in May', 'Arrivals'])
    await d.snap(info.outputPath('export-gallery.png'))
    await change('sort', 'title')
    expect(await rows()).toEqual(['Arrivals', 'Venice in May'])
    await change('filter', 'private')
    expect(await rows()).toEqual(['Arrivals'])
    await change('filter', 'shared')
    expect(await rows()).toEqual(['Venice in May'])
    await d.guest('document.querySelector("li:not([hidden]) a").click()')
    await d.ready('Venice in May')
    await expect.poll(() => d.guest('document.querySelector("main img").naturalWidth')).toBe(230)
    expect(await d.guest('document.querySelector("main img").getAttribute("src")')).toBe('images/1.png')
    expect(await d.guest('document.querySelector(".text").innerText')).toBe('Venice in May')
    expect(source.visits()).toBe(0)
  } finally {
    source.close()
  }
})

test('cancelling the export sheet releases the publisher and a second export can save normally', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const input = join(d.profile, 'Boards.zip')
  const out = join(d.profile, 'Cancelled.zip')
  await writeFile(
    input,
    zipSync({ 'Trip/easel.json': strToU8(JSON.stringify({ title: 'Trips', objects: [] })) }),
  )
  await choose(d, input, out)
  const p = d.page
  const save = p.getByText('Export All Easels', { exact: true })
  await expect(save).toBeVisible()
  // Hold just the first compression request so even a fast runner can
  // exercise cancellation after the pictures have been collected.
  await p.evaluate(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, data, ...rest: unknown[]) {
      if (Array.isArray(data?.boards)) {
        Worker.prototype.postMessage = send
        return
      }
      Reflect.apply(send, this, [data, ...rest])
    }
  })
  await save.click()
  const dialog = p.getByRole('dialog', { name: 'Saving your Easels…' })
  await expect(dialog).toContainText('Preparing ZIP…')
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('value', '1')
  await d.snap(info.outputPath('saving-easels.png'))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await readFile(out).catch(() => null)).toBeNull()
  await save.click()
  await expect(p.getByRole('status')).toHaveText('Easels exported')
  expect(unzipSync(await readFile(out))['Easel-1/easel.json']).toBeTruthy()
})

test('a short imported text frame fits all lines without moving its neighbors', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const input = join(d.profile, 'Fitted.json')
  const out = join(d.profile, 'Fitted.zip')
  const title = 'City guide'
  const lines = 'First stop\nSecond stop\nThird stop'
  const objects = [
    {
      frame: { x: 0.1, y: 0.055, width: 0.8, height: 0.05 },
      zIndex: 0,
      content: { type: 'text', string: title, paragraphStyle: 'h0', fontFamily: 'clean' },
    },
    {
      frame: { x: 0.12, y: 0.16, width: 0.66, height: 0.082 },
      zIndex: 1,
      content: { type: 'text', string: lines, paragraphStyle: 'h1', fontFamily: 'mono' },
    },
    {
      frame: { x: 0.12, y: 0.255, width: 0.66, height: 0.012 },
      zIndex: 2,
      content: { type: 'shape', kind: 'rectangle', color: 'lightBlue' },
    },
  ]
  await writeFile(input, JSON.stringify({ title, objects }))
  await choose(d, input, out)
  await expect(p.getByRole('status')).toHaveText('1 Easel imported')
  await pick(d, p.locator('.document-tile'), ['Open in Tab'])
  const canvas = p.getByLabel('Easel canvas')
  await expect(canvas).toBeVisible()
  const width = (await canvas.boundingBox())!.width
  const titleEditor = p.getByRole('textbox', { name: 'Easel title' })
  await expect(titleEditor).toHaveValue(title)
  const font = (name: string) =>
    p.getByRole('textbox', { name }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  await p.evaluate(async () => {
    await document.fonts.ready
  })
  await d.snap(info.outputPath('fitted-easel.png'))
  await canvas.dblclick({ position: { x: width * 0.44, y: width * 0.18 } })
  const editor = p.getByRole('textbox', { name: 'Easel text' })
  await expect(editor).toHaveValue(lines)
  const height = await editor.evaluate((e) => [e.clientHeight, e.scrollHeight])
  expect(height[0]).toBe(82)
  expect(height[1]).toBeLessThanOrEqual(82 + 44 * 0.11)
  const size = await font('Easel text')
  expect(size).toBeCloseTo(19.4219, 2)
  const titleSize = await font('Easel title')
  const retina = await p.evaluate(() => devicePixelRatio === 2)
  if (process.platform === 'linux') expect(titleSize).toBeCloseTo(retina ? 46.6406 : 46.9922, 2)
  expect(titleSize).toBeGreaterThan(45)
  expect(titleSize).toBeLessThan(48)
  await editor.press('Escape')
  const savedBoard = (await saved(d))[0]
  expect(savedBoard.objects[0]).toMatchObject({ width: 660, height: 82, style: 'h1', text: lines })
  expect(savedBoard.objects[1]).toMatchObject({ y: 255, height: 12 })
  expect(savedBoard.titleFrame).toMatchObject({ height: 50, style: 'h0' })
  await canvas.dblclick({ position: { x: width * 0.44, y: width * 0.18 } })
  await editor.fill('Changed')
  await expect.poll(() => font('Easel text')).toBe(44)
  await editor.press('Escape')
  await expect.poll(async () => (await saved(d))[0].objects[0].height).toBe(66)
})

test('an exported Easel fits fixed frames again after a resize and restores the original type at full width', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const source = await serveExport()
  try {
    const input = join(d.profile, 'City guide.json')
    const out = join(d.profile, 'City guide.html')
    const samples = [
      ['City guide', 'clean', 'h0', 0.8, 0.05],
      ['First stop\nSecond stop\nThird stop', 'mono', 'h1', 0.66, 0.082],
      ['One Day in Rome', 'clean', 'ultra', 0.39, 0.1],
      ['These words make a second line here.', 'hip', 'h1', 0.3, 0.08],
      ['Find a hotel\nVisit the ice cream shop\nRide the tram', 'fancy', 'h2', 0.3, 0.055],
      ['Summer', 'clean', 'h1', 0.5, 0.05],
      ['An ordinary caption', 'mono', 'body', 0.85, 0.04],
    ]
    const objects = samples.map(([string, fontFamily, paragraphStyle, width, height], i) => ({
      frame: { x: 0.1, y: 0.04 + i * 0.115, width, height },
      zIndex: i,
      content: { type: 'text', string, fontFamily, paragraphStyle },
    }))
    const png = info.outputPath('board.png')
    await writeFile(input, JSON.stringify({ title: 'City guide', objects }))
    await choose(d, input, png)
    await expect(d.page.locator('.document-tile')).toHaveCount(1)
    const thumbnail = d.page.locator('.document-tile img')
    await expect(thumbnail).toHaveAttribute('src', /^data:image\/png/)
    const preview = await thumbnail.getAttribute('src')
    const thumb = info.outputPath('thumb.png')
    await writeFile(thumb, Buffer.from(preview!.split(',')[1], 'base64'))
    await pick(d, d.page.locator('.document-tile'), ['Export as Image…'])
    // The exported board has a 48 pt margin, so the 155 pt caption
    // starts at y = 163 after recentering on the first frame at y = 40.
    // Count the three separate lines on the thumbnail and in the PNG.
    const bands = (file: string) =>
      d.app.evaluate(({ nativeImage }, file) => {
        const image = nativeImage.createFromPath(file)
        const { width } = image.getSize()
        if (!width) return []
        const scale = width / 946
        const pixels = image.toBitmap()
        const starts: number[] = []
        let ink = false
        for (let y = Math.floor(163 * scale); y < 245 * scale; y++) {
          const row = pixels.subarray(y * width * 4, (y + 1) * width * 4)
          const dark = row.some((value, i) => i % 4 === 0 && value < 190)
          if (dark && !ink) starts.push(y / scale - 8)
          ink = dark
        }
        return starts
      }, file)
    for (const image of [thumb, png]) {
      await expect.poll(async () => (await bands(image)).length).toBe(3)
      const starts = await bands(image)
      for (const [i, expected] of [161, 190, 219].entries()) {
        expect(Math.abs(starts[i] - expected)).toBeLessThan(image === thumb ? 4 : 2)
      }
    }
    await d.app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, out)
    await pick(d, d.page.locator('.document-tile'), ['Export as Web Page…'])
    await expect
      .poll(async () => (await readFile(out, 'utf8').catch(() => '')).endsWith('</html>'))
      .toBe(true)
    source.files.set('Board.html', await readFile(out))
    source.files.set(
      'Frame.html',
      strToU8(
        '<!doctype html><title>Frame</title><style>body{margin:0}iframe{border:none}</style><iframe src="Board.html" width="1000" height="900"></iframe>',
      ),
    )
    await d.page.keyboard.press('Escape')
    await d.open(source.url + 'Frame.html')
    await d.ready('Frame')
    const result = () =>
      d.guest<number[]>(`(async()=>{
      const f = document.querySelector("iframe").contentDocument
      await f.fonts.ready
      const viewport = f.defaultView
      await new Promise(done=>viewport.requestAnimationFrame(()=>viewport.requestAnimationFrame(done)))
      const scale = viewport.innerWidth/1000
      return [...f.querySelectorAll(".text")].map(e=>{
        const size = parseFloat(getComputedStyle(e).fontSize)
        const valid = e.scrollHeight <= e.clientHeight + Number(e.dataset.size)*0.11*f.documentElement.clientWidth/1000
        return valid ? Math.round(size/scale*100)/100 : -1
      })
    })()`)
    // Arc 1.178.2's offline viewer at a 1,000 point viewport. The
    // system typeface used for Clean can have a different width on Mac.
    const retina = await d.guest<boolean>('devicePixelRatio === 2')
    const rome = process.platform === 'linux' ? 46.09 : expect.any(Number)
    const title = process.platform === 'linux' ? (retina ? 46.64 : 46.99) : expect.any(Number)
    await expect.poll(result).toEqual([title, 19.42, rome, 31.45, 14.77, 44, 15])
    const wide = await result()
    expect(wide[0]).toBeGreaterThan(45)
    expect(wide[0]).toBeLessThan(48)
    expect(wide[2]).toBeGreaterThan(0)
    await d.guest('document.querySelector("iframe").width=540')
    await expect
      .poll(result)
      .toEqual([
        process.platform === 'linux' ? 46.99 : expect.any(Number),
        19.25,
        rome,
        31.45,
        14.66,
        44,
        15,
      ])
    expect((await result()).every((n) => n > 0)).toBe(true)
    await d.snap(info.outputPath('fitted-export.png'))
    await d.guest('document.querySelector("iframe").width=1000')
    await expect.poll(result).toEqual(wide)
  } finally {
    source.close()
  }
})

test('an accented Easel folder restores the date, badge and shared picture when Finder changes the spelling', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Trip export')
  const boardName = 'Café à Kyoto'
  const dir = join(root, boardName.normalize('NFD'))
  const pictureName = 'Pâtisserie 花.png'
  const local = join(dir, 'images', pictureName.normalize('NFD'))
  const bytes = await picture(d)
  const data = board(d.url)
  data.title = 'Pâtisserie à Kyoto'
  const file = JSON.stringify(data)
    .replace('images/postcard.png', 'images/' + encodeURIComponent(pictureName))
    .replace('images/postcard.png', 'images/' + pictureName)
  await mkdir(join(dir, 'images'), { recursive: true })
  await writeFile(local, bytes)
  await writeFile(join(dir, 'easel.json'), file)
  await writeFile(
    join(root, 'index.html'),
    '<ul><li data-created="1591182230" data-edited="1700000000" data-shared="true"><a class="row" href="' +
      encodeURIComponent(boardName) +
      '/index.html">Trip</a></li></ul>',
  )
  await choose(d, root, '')
  await expect(d.page.locator('.document-tile')).toHaveCount(1)
  await d.snap(info.outputPath('easel-accented.png'))
  const verify = async () => {
    const docs = await saved(d)
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      title: data.title,
      created: 1591182230000,
      updated: 1700000000000,
      wasShared: true,
    })
    const picture = docs[0].objects.find((o) => o.kind === 'image')?.href
    expect(picture).toMatch(/^arc-media:\/\//)
    expect(docs[0].objects.find((o) => o.kind === 'link')?.image).toBe(picture)
    return picture
  }
  const image = await verify()
  await d.restart()
  expect(await verify()).toBe(image)
  expect(await readFile(local)).toEqual(bytes)
  expect(await readFile(join(dir, 'easel.json'), 'utf8')).toBe(file)
})

test('Finder can ZIP individual Web Page exports and each board still owns its artwork after restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const input = join(d.profile, 'Trip.zip')
  const out = join(d.profile, 'May in Venice.html')
  const compressed = join(d.profile, 'Web Pages.zip')
  const data = board(d.url)
  await writeFile(
    input,
    zipSync({
      'Trip/easel.json': strToU8(JSON.stringify(data)),
      'Trip/images/postcard.png': await picture(d),
    }),
  )
  await choose(d, input, out)
  const tiles = d.page.locator('.document-tile')
  await expect(tiles).toHaveCount(1)
  await pick(d, tiles, ['Export as Web Page…'])
  await expect
    .poll(async () => (await readFile(out, 'utf8').catch(() => '')).endsWith('</html>'))
    .toBe(true)
  const file = await readFile(out)
  const archive = zipSync({
    'Web Pages/May in Venice.html': file,
    'Web Pages/Second/index.html': file,
    'Web Pages/Second/images/1.png': strToU8('not a picture'),
  })
  await writeFile(compressed, archive)
  await choose(d, compressed, '')
  await expect(d.page.getByRole('status')).toHaveText('2 Easels imported · 2 recovered from HTML')
  await expect(tiles).toHaveCount(3)
  const inspectCopies = async () => {
    const docs = await saved(d)
    expect(docs).toHaveLength(3)
    const pictures = docs.map((doc) => {
      expect(doc.title).toBe(data.title)
      const ref = doc.objects.find((o) => o.kind === 'image')?.href
      expect(ref).toMatch(/^arc-media:\/\//)
      expect(doc.objects.find((o) => o.kind === 'link')?.image).toBe(ref)
      return ref
    })
    expect(new Set(pictures).size).toBe(3)
    return pictures.sort()
  }
  const pictures = await inspectCopies()
  await d.snap(info.outputPath('packed-pages.png'))
  await d.restart()
  expect(await inspectCopies()).toEqual(pictures)
  expect((await readFile(compressed)).equals(archive)).toBe(true)
  expect((await readFile(out)).equals(file)).toBe(true)
})

test('PNG and JPEG Easels become movable single pictures without an extra title or a blank board for a damaged file', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const first = join(d.profile, 'Venice.png')
  const second = join(d.profile, 'Late lunch.JPEG')
  const corrupt = join(d.profile, 'Torn.png')
  const small = await picture(d)
  const wide = Buffer.from(
    await d.page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1800
      canvas.height = 750
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#34aca4'
      ctx.fillRect(0, 0, 1800, 750)
      ctx.fillStyle = '#153858'
      ctx.fillRect(600, 150, 950, 370)
      return canvas.toDataURL('image/jpeg', 0.98).split(',')[1]
    }),
    'base64',
  )
  await writeFile(first, small)
  await writeFile(second, wide)
  await writeFile(corrupt, small.subarray(0, 12))
  await choose(d, [first, corrupt, second], '')
  await expect(d.page.getByRole('status')).toHaveText('2 Easels imported · 2 image-only · 1 skipped')
  const tiles = d.page.locator('.document-tile')
  await expect(tiles).toHaveCount(2)
  const verify = async () => {
    const docs = await saved(d)
    expect(docs.map((doc) => doc.title).sort()).toEqual(['Late lunch', 'Venice'])
    const hrefs = docs.map((doc) => {
      expect(doc.titleFrame).toBeNull()
      expect(doc.objects).toHaveLength(1)
      const [item] = doc.objects
      expect(item).toMatchObject({
        kind: 'image',
        alt: doc.title,
        y: 50,
        ...(doc.title === 'Venice'
          ? { width: 230, height: 200, x: 385 }
          : { width: 900, height: 375, x: 50 }),
      })
      expect(item.href).toMatch(/^arc-media:\/\//)
      return item.href
    })
    expect(new Set(hrefs).size).toBe(2)
    return hrefs.sort()
  }
  const refs = await verify()
  await d.snap(info.outputPath('easel-image-files.png'))
  await d.restart()
  expect(await verify()).toEqual(refs)
  expect(await readFile(first)).toEqual(small)
  expect(await readFile(second)).toEqual(wide)
})
