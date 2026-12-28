import { readFile, rename, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { windowPixel } from './windowCapture'

async function prepare(d: Desktop) {
  await d.skip()
  await d.page.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ app, shell }, path) => {
    app.setPath('downloads', path)
    shell.openPath = async (path) => {
      Object.assign(globalThis, { openedFile: path })
      return ''
    }
  }, d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
}
const opened = (d: Desktop) => d.app.evaluate(() => (globalThis as { openedFile?: string }).openedFile)
const rows = (d: Desktop) =>
  d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)

async function save(d: Desktop, name: string, width = 720) {
  await d.guest(`(async()=>{
    const link=document.querySelector('#file')
    const name=${JSON.stringify(name)}
    const canvas=document.createElement('canvas')
    canvas.width=${width}
    canvas.height=480
    const context=canvas.getContext('2d')
    const colors=context.createLinearGradient(0,0,canvas.width,canvas.height)
    colors.addColorStop(0,'#4260bf')
    colors.addColorStop(1,'#73d7c6')
    context.fillStyle=colors
    context.fillRect(0,0,canvas.width,canvas.height)
    const file= ${width} > 0 ? await new Promise(resolve=>canvas.toBlob(resolve)) : new Blob(['A plain text document'],{type:name.endsWith('png')?'image/png':'text/plain'})
    link.href=URL.createObjectURL(file)
    link.download=name
    return true
  })()`)
  await d.guestClick('#file')
  await expect
    .poll(async () => (await rows(d)).find((row) => row.name === name)?.fileVersion, { timeout: 25000 })
    .toBeTruthy()
}
const library = (d: Desktop) => d.page.getByRole('button', { name: 'Library', exact: true }).click()
const preview = (d: Desktop) => d.page.getByRole('dialog', { name: 'Preview Image' })

test('Downloads preview navigates just the filtered images, restores focus and leaves text to the default app', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await save(d, 'Beach.png', 320)
  await save(d, 'Guide.txt', 0)
  await save(d, 'Lagoon.png')
  await library(d)
  const search = p.getByLabel('Search Downloads')
  await expect(search).toBeVisible()
  const media = p.getByRole('button', { name: 'Media', exact: true })
  const lagoon = p.getByRole('button', { name: 'Lagoon.png Image' })
  const beach = p.getByRole('button', { name: 'Beach.png Image' })
  await lagoon.click()
  const panel = preview(d)
  const image = panel.locator('img:not(.blurred)')
  const button = (name: string) => panel.getByRole('button', { name })
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await expect(image).toHaveAttribute('src', /^blob:/)
  await expect(button('Previous Image')).toBeDisabled()
  await expect(button('Next Image')).toBeEnabled()
  await expect(button(process.platform === 'darwin' ? 'Open in Preview' : 'Open Image')).toBeVisible()
  expect(await opened(d)).toBeUndefined()
  await expect.poll(async () => Math.round((await image.boundingBox())!.width)).toBe(579)
  await expect(button(process.platform === 'darwin' ? 'Open in Preview' : 'Open Image')).toBeEnabled()
  await expect
    .poll(async () => {
      const [red, , blue] = await windowPixel(d, 512, 340)
      return blue - red
    })
    .toBeGreaterThan(55)
  await d.snap(info.outputPath('download-preview.png'))
  await button('Next Image').click()
  await expect(image).toHaveJSProperty('naturalWidth', 320)
  await expect(button('Next Image')).toBeDisabled()
  await p.keyboard.press('ArrowLeft')
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await p.keyboard.press('ArrowRight')
  await expect(image).toHaveJSProperty('naturalWidth', 320)
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(beach).toBeFocused()
  await search.fill('Lagoon')
  await expect(beach).toHaveCount(0)
  await expect(p.locator('.archive-rows h4')).toHaveCount(0)
  expect((await lagoon.boundingBox())!.y).toBe(56)
  const thumbnail = lagoon.locator('img')
  if (process.platform === 'darwin') {
    await expect(thumbnail).toHaveJSProperty('naturalWidth', 96)
    await expect(thumbnail).toHaveJSProperty('naturalHeight', 64)
    await expect(thumbnail).toHaveCSS('object-fit', 'contain')
  }
  await lagoon.hover({ position: { x: 70, y: 20 } })
  const filename = p.getByRole('tooltip').filter({ hasText: 'Lagoon.png' })
  await expect(filename).toBeVisible()
  const clear = p.getByRole('button', { name: 'Clear search' })
  await expect(clear).toHaveCSS('opacity', '0')
  const row = (await lagoon.boundingBox())!
  const label = (await filename.boundingBox())!
  expect(label.x - row.x).toBeCloseTo(100, 0)
  expect(label.y - row.y).toBeCloseTo(40, 0)
  await d.snap(info.outputPath('download-search.png'))
  await search.hover()
  await expect(clear).toHaveCSS('opacity', '1')
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await lagoon.click()
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await expect(button('Previous Image')).toBeDisabled()
  await expect(button('Next Image')).toBeDisabled()
  await expect.poll(async () => Math.round((await image.boundingBox())!.width)).toBe(579)
  await expect(filename).toHaveCount(0)
  await d.snap(info.outputPath('download-preview-dark.png'))
  await button('Close Preview').click()
  await expect(panel).toHaveCount(0)
  await expect(lagoon).toBeFocused()
  await expect(search).toHaveValue('Lagoon')
  await search.fill('')
  await p.locator('.download-row .row-info').filter({ hasText: 'Guide.txt' }).click()
  await expect.poll(() => opened(d)).toBe(join(d.profile, 'Guide.txt'))
  await expect(panel).toHaveCount(0)
  await media.click()
  await expect(p.getByRole('button', { name: 'Show Media' })).toBeVisible()
})

test('the preview is bound to the finished image, Profile and version and never accepts a path', async ({
  desktop: d,
}) => {
  await prepare(d)
  await save(d, 'Lagoon.png')
  const download = (await rows(d))[0]
  const p = d.page
  const get = (id = download.id, profileId = download.profileId) =>
    p.evaluate(
      async (input) => {
        try {
          const data = await window.arc.request('previewDownload', input)
          return data?.mime ?? null
        } catch {
          return null
        }
      },
      { id, profileId },
    )
  expect(await get()).toBe('image/png')
  expect(await get(download.id, 'other')).toBeNull()
  expect(await get(download.path)).toBeNull()
  const saved = join(d.profile, 'Backup.png')
  const bytes = await readFile(download.path)
  await rename(download.path, saved)
  await symlink(saved, download.path)
  expect(await get()).toBeNull()
  await unlink(download.path)
  await writeFile(download.path, bytes)
  expect(await get()).toBeNull()
  await unlink(download.path)
  await rename(saved, download.path)
  expect(await get()).toBe('image/png')
  await save(d, 'Notes.png', 0)
  expect(await get((await rows(d))[0].id)).toBeNull()
  await library(d)
  await p.getByRole('button', { name: 'Notes.png Image' }).click()
  await expect(preview(d)).toContainText('This image is unavailable.')
  await expect(preview(d).locator('.secondary')).toBeDisabled()
  expect(await opened(d)).toBeUndefined()
  await p.keyboard.press('ArrowRight')
  await expect(preview(d).locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 720)
  await p.mouse.click(10, 10)
  await expect(preview(d)).toHaveCount(0)
})
