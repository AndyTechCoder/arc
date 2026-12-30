import { exitVia } from './pictureExit'
import { movieFixture } from './movieFixture'
import { postcardPDF } from './pdfFixture'
import { test, expect, primary, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'
import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function choose(d: Desktop, path: string) {
  await d.app.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async (...args: unknown[]) => {
      dialog.showOpenDialog = original
      Reflect.set(globalThis, 'pickedLocal', args.at(-1))
      return { canceled: false, filePaths: [path] }
    }
  }, path)
}
async function content(d: Desktop, text: string) {
  await expect
    .poll(() => d.guest('document.body.innerText').catch(() => ''), { timeout: 6500 })
    .toContain(text)
}

test('Command Bar file choice stays local, remembers the document and asks again if it changes identity', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Notes #1 café.txt')
  const url = pathToFileURL(path).href
  await writeFile(path, 'Meeting notes\n4 pm today')
  await choose(d, path)
  await d.open(url)
  await content(d, 'Meeting notes')
  expect(await d.app.evaluate(() => Reflect.get(globalThis, 'pickedLocal')?.defaultPath)).toBe(path)
  await expect(d.page.locator('.side-row.current')).toContainText('Notes #1 café.txt')
  expect(JSON.stringify(await d.snapshot())).not.toContain(d.profile)
  const documentURL = await d.guest('location.href')
  expect(documentURL).toMatch(/^arc-file:\/\/[a-f0-9-]{36}\/Notes%20%231%20caf%C3%A9\.txt$/)
  await d.page.getByRole('button', { name: 'Edit URL' }).click()
  const field = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  await expect(field).toHaveValue(url)
  // Re-submitting the current address refreshes the same grant. Editing
  // it to point at another file still requires the system picker.
  await writeFile(path, 'Meeting notes\n5 pm today')
  await d.app.evaluate(({ dialog }) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      Reflect.set(globalThis, 'askedAgain', true)
      return { canceled: true, filePaths: [] }
    }
  })
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await content(d, '5 pm today')
  expect(await d.guest('location.href')).toBe(documentURL)
  const askedAgain = () => d.app.evaluate(() => Reflect.has(globalThis, 'askedAgain'))
  expect(await askedAgain()).toBe(false)
  await d.page.getByRole('button', { name: 'Edit URL' }).click()
  await field.fill(url + '.other.txt')
  await field.press('Enter')
  await expect.poll(askedAgain).toBe(true)
  expect(await d.guest('location.href')).toBe(documentURL)
  await field.press('Escape')
  await d.page.locator('.address').hover()
  await d.page.getByRole('button', { name: 'Site Control Center' }).click()
  const card = d.page.locator('.site-card')
  await expect(card).toContainText('Local file')
  await card.getByRole('button', { name: 'Zoom In' }).click()
  await expect(card).toContainText('110%')
  await card.getByTitle('Reset Zoom').click()
  await expect(card).toContainText('100%')
  await d.snap(info.outputPath('local-notes.png'))
  await d.page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await applicationAction(d, 'copy')
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(url)
  await applicationAction(d, 'markdown')
  await expect
    .poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe('[Notes #1 café.txt](' + url + ')')
  await writeFile(path, 'New words')
  await applicationAction(d, 'reload')
  await content(d, 'New words')
  await d.restart()
  await content(d, 'New words')
  expect(await d.guest('location.href')).toEqual(documentURL)
  await rename(path, path + '.old')
  await writeFile(path, 'Replacement')
  await applicationAction(d, 'reload')
  const failed = d.page.locator('.load-failed')
  await expect(failed).toContainText('This file can’t be opened')
  await choose(d, path)
  await failed.getByRole('button', { name: 'Choose File…' }).click()
  await content(d, 'Replacement')
  expect(await d.guest('location.href')).not.toEqual(documentURL)
})

test('self-contained HTML runs in an isolated tab and only a real click opens a web link in the Profile', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Hello.html')
  await writeFile(
    path,
    '<!doctype html><title>Local</title><p>Loading</p><a id="go" href="' +
      d.url +
      '">Read journal</a><script>document.querySelector("p").textContent = "Inline"; window.open("' +
      d.url +
      '")</script>',
  )
  await choose(d, path)
  await d.open('Open File')
  await content(d, 'Inline')
  expect(await d.guest('[typeof window.arc,typeof require,typeof process]')).toEqual([
    'undefined',
    'undefined',
    'undefined',
  ])
  expect(
    await d.guest(
      'Promise.all(["other.txt","file:///unselected.txt",' +
        JSON.stringify(d.url) +
        '].map(url=>fetch(url).then(()=>true,()=>false)))',
    ),
  ).toEqual([false, false, false])
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  await d.guestClick('#go')
  await content(d, 'Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  const row = d.page.locator('.side-row').filter({ hasText: 'Hello.html' })
  await row.click({ modifiers: ['Shift'] })
  await applicationAction(d, 'copy')
  await expect
    .poll(() => d.app.evaluate(async ({ clipboard }) => (await clipboard.readText()).split('\n').sort()))
    .toEqual([d.url, pathToFileURL(path).href].sort())
  await row.click()
  await content(d, 'Inline')
  await d.guestKey('L', [process.platform === 'darwin' ? 'meta' : 'control'])
  await d.enter(new URL('/next', d.url).href)
  await content(d, 'Italian Gardens')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})
test('Finder opens a video in Little Arc which can be promoted into the sidebar', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Trail.webm')
  await writeFile(path, await movieFixture())
  const main = d.page
  const little = () => d.app.windows().find((w) => w !== main && w.url() === main.url())
  await d.app.evaluate(({ app }, path) => app.emit('open-file', { preventDefault() {} }, path), path)
  await expect.poll(() => !!little()).toBe(true)
  const popup = (d.page = little()!)
  await expect(popup.locator('.little-toolbar')).toBeVisible()
  await expect
    .poll(() => d.guest('document.querySelector("video")?.videoWidth').catch(() => 0))
    .toBe(160)
  await d.guest(`(async () => {
    const player = document.querySelector("video")
    player.loop = true
    player.muted = true
    player.volume = 0.4
    player.playbackRate = 1.5
    await player.play()
  })()`)
  await expect.poll(() => d.guest('document.querySelector("video")?.currentTime')).toBeGreaterThan(0)
  await d.snap(info.outputPath('little-file.png'))
  const media = () =>
    d.guest(`(() => {
    const v = document.querySelector("video")
    return { controls:v.controls, loop:v.loop, muted:v.muted, volume:v.volume, speed:v.playbackRate, paused:v.paused }
  })()`)
  const playing = { controls: true, loop: true, muted: true, volume: 0.4, speed: 1.5, paused: false }
  await expect.poll(media).toEqual(playing)
  const closed = popup.waitForEvent('close')
  await applicationAction(d, 'moveHere')
  await closed
  d.page = main
  await expect(main.locator('.side-row.current')).toContainText('Trail.webm')
  await expect
    .poll(() => d.guest('document.querySelector("video")?.videoWidth').catch(() => 0))
    .toBe(160)
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    await expect.poll(media).toEqual(playing)
    const at = await d.guest('document.querySelector("video").currentTime')
    await expect.poll(() => d.guest('document.querySelector("video").currentTime')).not.toBe(at)
  }
  expect((await d.snapshot()).archive).toHaveLength(0)
})
test('a chosen PDF opens in Chromium’s inline document viewer', async ({ desktop: d }, info) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Postcard.pdf')
  await writeFile(path, postcardPDF())
  await choose(d, path)
  await d.open('Open File')
  await expect(d.page.locator('.side-row.current')).toContainText('Postcard.pdf')
  await expect.poll(() => d.guest('document.contentType').catch(() => '')).toBe('application/pdf')
  // Chromium embeds its PDF viewer in a closed shadow tree. An outer
  // document or a toolbar alone can still leave a blank page.
  await expect
    .poll(() =>
      d.app.evaluate(async ({ webContents }) => {
        const frames = webContents.getAllWebContents().flatMap((w) => w.mainFrame.framesInSubtree)
        const viewer = frames.find((f) =>
          f.url.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'),
        )
        if (!viewer?.frames.some((frame) => frame.url.startsWith('arc-file:'))) return false
        return viewer
          .executeJavaScript(
            '!!document.querySelector("pdf-viewer")?.shadowRoot?.querySelector("#toolbar")',
          )
          .catch(() => false)
      }),
    )
    .toBe(true)
  await expect
    .poll(() =>
      d.app.evaluate(async ({ webContents }) => {
        const page = webContents.getAllWebContents().find((w) => w.getURL().startsWith('arc-file:'))
        if (!page) return false
        const bmp = (await page.capturePage()).resize({ width: 50, height: 40 }).toBitmap()
        let green = 0
        for (let i = 0; i < bmp.length; i += 4)
          if (bmp[i] >= 80 && bmp[i] < 145 && bmp[i + 1] > 115 && bmp[i + 1] < 173 && bmp[i + 2] < 35)
            green++
        return green > 150
      }),
    )
    .toBe(true)
  await d.snap(info.outputPath('local-pdf.png'))
  await d.guestKey('F', [primary])
  const field = d.page.getByRole('textbox', { name: 'Find in page' })
  await expect(field).toBeFocused()
  await field.fill('from Rome')
  await expect(d.page.locator('.find [role=status]')).toHaveText('1/1')
  await d.snap(info.outputPath('local-pdf-find.png'))
  await field.fill('unlikely phrase')
  await expect(d.page.locator('.find [role=status]')).toHaveText('NOT FOUND')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
})
test('Incognito never saves a file tab and synthetic drag data cannot open a path', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const fake = await main.evaluate(() => window.arc.openDroppedFiles([new File(['hello'], 'fake.txt')]))
  expect(fake).toEqual([])
  const path = join(d.profile, 'Downloads', 'Private words.txt')
  await writeFile(path, 'No private tab restoration')
  const wait = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  const privateTab = (d.page = await wait)
  await choose(d, path)
  await d.enter(path)
  await content(d, 'No private tab restoration')
  const url = await d.guest<string>('location.href')
  expect(await main.evaluate((url) => window.arc.request('documentLocation', url), url)).toBeNull()
  await privateTab.close()
  d.page = main
  expect(JSON.stringify(await d.snapshot())).not.toContain('arc-file:')
  await d.restart()
  expect(await d.page.evaluate((url) => window.arc.request('documentLocation', url), url)).toBeNull()
  expect(JSON.stringify(await d.snapshot())).not.toContain('arc-file:')
})

test('a Finder location follows external link routing and an Internet Shortcut selected with Open File stays in this window', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const path = join(d.profile, 'Downloads', 'Rome.webloc')
  await writeFile(
    path,
    '<plist version="1.0"><dict><key>URL</key><string>' + d.url + 'next</string></dict></plist>',
  )
  const wait = d.app.waitForEvent('window')
  await d.app.evaluate(({ app }, path) => app.emit('open-file', { preventDefault() {} }, path), path)
  const little = (d.page = await wait)
  await expect(little.locator('.little-toolbar')).toBeVisible()
  await d.ready('Italian Gardens')
  const closed = little.waitForEvent('close')
  await little.close()
  await closed
  d.page = main
  const url = join(d.profile, 'Downloads', 'Hotel.url')
  await writeFile(url, '[InternetShortcut]\r\nURL=' + d.url + '\r\n')
  await choose(d, url)
  await main.evaluate(() => window.arc.request('command', { id: 'openFile' }))
  await d.ready('Hotel de Russie')
  const data = await d.snapshot()
  expect(data.spaces[0].today).toHaveLength(1)
  expect(JSON.stringify(data)).not.toContain(d.profile)
})

test('a chosen XHTML document uses the XML renderer and keeps local content in its own tab', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'A page.xhtml')
  await writeFile(
    path,
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Field Notes</title></head>
<body><p id="entry">Autumn in Québec</p><a id="open" href="${d.url}">Open journal</a></body></html>`,
  )
  await choose(d, path)
  await d.open('Open File')
  await content(d, 'Autumn in Québec')
  expect(
    await d.guest(
      '[document.contentType,document.documentElement.namespaceURI,document.getElementById("entry").localName]',
    ),
  ).toEqual(['application/xhtml+xml', 'http://www.w3.org/1999/xhtml', 'p'])
  await expect(d.page.locator('.side-row.current')).toContainText('A page.xhtml')
  await d.guestClick('#open')
  await content(d, 'Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})

test('a Finder movie in Little Arc enters Picture in Picture and returns to the same player', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Trail.webm')
  await writeFile(path, await movieFixture())
  const main = d.page
  const little = () => d.app.windows().find((w) => w !== main && w.url() === main.url())
  await d.app.evaluate(({ app }, file) => app.emit('open-file', { preventDefault() {} }, file), path)
  await expect.poll(() => !!little()).toBe(true)
  const popup = (d.page = little()!)
  await expect(popup.locator('.little-toolbar')).toBeVisible()
  await expect
    .poll(() => d.guest('document.querySelector("video")?.videoWidth').catch(() => 0))
    .toBe(160)
  await d.guest(`(async()=>{
    const video=window.originalPlayer=document.querySelector('video')
    video.loop=true
    video.muted=true
    video.playbackRate=1.5
    await video.play()
  })()`)
  await expect.poll(() => d.guest('originalPlayer.duration')).toBeLessThan(5)
  const pip = () => d.guest('document.pictureInPictureElement===window.originalPlayer')
  await applicationAction(d, 'pictureInPicture')
  await expect.poll(pip).toBe(true)
  if (process.platform === 'darwin') {
    const controls = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
    await expect.poll(() => !!controls()).toBe(true)
    const overlay = controls()!
    await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect(overlay.locator('#site')).toHaveText('')
    await overlay.keyboard.press('Space')
    await expect.poll(() => d.guest('window.originalPlayer.paused')).toBe(true)
    await overlay.keyboard.press('Space')
    await expect.poll(() => d.guest('window.originalPlayer.paused')).toBe(false)
    await exitVia(overlay, 'Back to Tab')
  } else await applicationAction(d, 'pictureInPicture')
  await expect.poll(pip).toBe(false)
  expect(
    await d.guest(
      'originalPlayer===document.querySelector("video") && !originalPlayer.paused && originalPlayer.playbackRate===1.5',
    ),
  ).toBe(true)
  await expect(popup.locator('.little-toolbar')).toBeVisible()
})

test('a pasted file URL with spaces opens the local chooser and never becomes a web search', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Rome visit.txt')
  await d.app.evaluate(({ dialog }) => {
    const chosen: (string | undefined)[] = []
    Reflect.set(globalThis, 'localFileHints', chosen)
    dialog.showOpenDialog = async (
      owner: Electron.BaseWindow | Electron.OpenDialogOptions,
      options?: Electron.OpenDialogOptions,
    ) => {
      chosen.push((options ?? (owner as Electron.OpenDialogOptions)).defaultPath)
      return { canceled: true, filePaths: [] }
    }
  })
  const before = await d.snapshot()
  const hints = () => d.app.evaluate(() => Reflect.get(globalThis, 'localFileHints') as string[])
  await d.page.locator('button.new-tab,.side-row.new-tab').first().click()
  const field = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  for (const [i, prefix] of ['file:', 'file://localhost', 'file://'].entries()) {
    await field.fill(prefix + path)
    await expect(d.page.getByRole('option')).toHaveCount(1)
    await expect(d.page.getByRole('option')).toContainText('Open File')
    await field.press('Enter')
    await expect.poll(hints).toHaveLength(i + 1)
    // Cancelling leaves the original text ready to edit.
    await expect(field).toHaveValue(prefix + path)
  }
  await field.press('Escape')
  expect(await hints()).toEqual([path, path, path])
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
})
