import { pick } from './nativeMenu'
import { readFile, symlink, unlink, writeFile, mkdir, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'

async function prepare(d: Desktop) {
  await d.skip()
  await d.app.evaluate(({ app }, profile) => app.setPath('downloads', profile), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
}
const download = (d: Desktop) => d.guest('document.querySelector("#file").click()')

test('the completed file travels to the Library and lands under the thumbnail', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const element = document.querySelector('.download-flight')
      const animation = element?.getAnimations()[0]
      if (!animation) return
      observer.disconnect()
      animation.pause()
      animation.currentTime = Number(animation.effect?.getTiming().duration) / 2
    })
    observer.observe(document.querySelector('.flight-layer')!, { childList: true })
  })
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  const flight = p.locator('.download-flight')
  await expect(flight).toHaveCSS('opacity', '1')
  const frames = await flight.evaluate((el) =>
    (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes().map((f) => {
      const matrix = new DOMMatrix(String(f.transform))
      return { x: matrix.e, y: matrix.f, diameter: Math.hypot(matrix.a, matrix.b) * 48 }
    }),
  )
  expect(frames.length).toBeGreaterThan(40)
  expect(frames[0].diameter).toBeCloseTo(32, 1)
  expect(Math.max(...frames.map((f) => f.diameter))).toBeGreaterThan(47)
  await d.snap(info.outputPath('download-flight.png'))
  const bin = (await p.locator('.download-bin').boundingBox())!
  expect(bin).toMatchObject({ width: 32, height: 32 })
  expect(frames.at(-1)!.x).toBeCloseTo(bin.x + 16, 1)
  expect(frames.at(-1)!.y).toBeCloseTo(bin.y + 16, 1)
  await flight.evaluate((el) => el.getAnimations()[0].finish())
  await expect(flight).toHaveCount(0)
  await expect(p.locator('.download-bin')).toBeVisible()
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.locator('.library')).toBeVisible()
  await expect(p.locator('.download-bin')).toHaveCount(0)
})

test('recent Downloads are ordered, draggable and scoped to regular files in the active Profile', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt')
  await expect(p.locator('.download-flight')).toHaveCount(0)
  await download(d)
  await expect(bin).toHaveAttribute('data-file', 'Rome (1).txt')
  const library = p.getByLabel('Library', { exact: true })
  await library.hover()
  const labels = p.locator('.file-label strong')
  await expect(labels).toHaveText(['Rome.txt', 'Rome (1).txt'])
  await d.snap(info.outputPath('dock-files.png'))
  const [a, b] = await p
    .locator('.recent-thumbnail')
    .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))
  expect(a).toMatchObject({ x: 8, width: 40, height: 40 })
  expect(b.y - a.y).toBe(56)
  expect((await bin.boundingBox())!.y).toBeGreaterThan(b.y + b.height)
  expect((await labels.first().boundingBox())?.x).toBe(61)
  await expect(p.locator('.file-label').first()).toHaveAttribute('draggable', 'true')
  await p.mouse.move(110, 60)
  await expect(labels).toHaveCount(0)
  const result = await p.evaluate(async () => {
    const { downloads } = await window.arc.request('bootstrap', undefined)
    return window.arc.request('downloadImages', {
      profileId: 'unknown',
      ids: downloads.map((d) => d.id),
    })
  })
  expect(result).toEqual([])
  const first = join(d.profile, 'Rome.txt')
  const second = join(d.profile, 'Rome (1).txt')
  await unlink(first)
  await symlink(second, first)
  await library.hover()
  await expect(labels).toHaveText(['Rome (1).txt'])
  await labels.first().hover()
  await p.getByLabel('Remove from List', { exact: true }).click()
  await expect(labels).toHaveCount(0)
  await expect(bin).toHaveCount(0)
  expect(await readFile(second, 'utf8')).toBe('Travel journal')
})

test('the Library opens before a stalled system thumbnail arrives', async ({ desktop: d }) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ app, nativeImage }) => {
    const hold = () => new Promise<Electron.NativeImage>(() => {})
    if (process.platform === 'darwin') nativeImage.createThumbnailFromPath = hold
    app.getFileIcon = hold
  })
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  await p.getByLabel('Library', { exact: true }).hover()
  const file = p.locator('.recent-download')
  await expect(file.locator('strong')).toHaveText('Rome.txt', { timeout: 1200 })
  await expect(file.locator('.recent-thumbnail svg')).toBeVisible()
  await file.locator('.file-label').hover()
  await p.getByLabel('Remove from List', { exact: true }).click()
  await expect(file).toHaveCount(0)
  expect(await readFile(join(d.profile, 'Rome.txt'), 'utf8')).toBe('Travel journal')
})

test('optional Downloads folder joins the hover list only, tracks changes and forgets access when disabled', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Downloads')
  await mkdir(join(root, 'Tickets'), { recursive: true })
  await writeFile(join(root, 'Tickets', 'Private.pdf'), 'nested')
  await writeFile(join(root, 'Costs.txt'), 'external')
  await writeFile(join(root, '.secret'), 'private')
  await writeFile(join(root, 'active.crdownload'), 'part')
  const stamp = Date.now() / 1000
  await utimes(join(root, 'Tickets'), stamp - 10, stamp - 10)
  await utimes(join(root, 'Costs.txt'), stamp - 80, stamp - 80)
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ app }, root) => app.setPath('downloads', root), root)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  const trigger = p.getByRole('button', { name: 'Library', exact: true })
  const labels = p.locator('.file-label strong')
  const toggle = () => pick(d, trigger, ['Show Recent Items from Downloads on Hover'])
  const list = () =>
    p.evaluate((profileId) => window.arc.request('recentFolder', { op: 'watch', profileId }), profileId)
  expect(await list()).toMatchObject({ enabled: false, files: [] })
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
  await toggle()
  await p.mouse.move(350, 160)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt'])
  if (process.platform === 'darwin') await expect(p.locator('.recent-thumbnail img')).toHaveCount(3)
  await d.snap(info.outputPath('tray-other-items.png'))
  const state = await list()
  expect(state.files.map((i) => i.name)).toEqual(['Tickets', 'Costs.txt'])
  expect(JSON.stringify(state)).not.toContain(root)
  const first = state.files[1]
  await writeFile(join(root, 'New document.part'), 'new')
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  const costs = p.locator('.recent-download').filter({ hasText: 'Costs.txt' })
  await costs.hover()
  await costs.getByRole('button', { name: 'Remove from List' }).click()
  await expect(labels).toHaveText(['Tickets', 'Rome.txt', 'New document.part'])
  expect(await readFile(join(root, 'Costs.txt'), 'utf8')).toBe('external')
  await trigger.click()
  await p.locator('.library-button').filter({ hasText: 'Downloads' }).click()
  await expect(p.locator('.download-row')).toHaveCount(1)
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
  await pick(d, trigger, ['Show Hidden Downloads on Hover'])
  await p.mouse.move(420, 160)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  await toggle()
  await expect.poll(list).toMatchObject({ enabled: false, files: [] })
  expect(
    await p.evaluate(
      ({ id, profileId }) => window.arc.request('recentFolder', { op: 'icon', id, profileId }),
      { id: first.id, profileId },
    ),
  ).not.toHaveProperty('icon')
  await p.mouse.move(350, 165)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
})
