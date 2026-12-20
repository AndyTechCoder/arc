import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectSpace, routing, rule, little, recent } from '../arcRoutes'
import { applicationAction } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

async function choose(d: Desktop, name: string, body: unknown) {
  const file = join(d.profile, name)
  await writeFile(file, JSON.stringify(body))
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  await applicationAction(d, 'import')
  await d.page.getByRole('button', { name: /Choose File/ }).click()
  return file
}

test('routes map only to imported Spaces, support manual choices and persist into the next typed URL', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await choose(d, 'StorableSidebar.json', { items: [], spaces: [projectSpace] })
  await d.page
    .getByRole('dialog', { name: 'Import Preview' })
    .getByRole('button', { name: 'Import', exact: true })
    .click()
  await expect(d.page.locator('.space-name')).toHaveText('Studio')
  await d.restart()
  const p = d.page
  const before = await d.snapshot()
  const [personal, , studio] = before.spaces
  const input = routing(d.url)
  const file = await choose(d, 'StorableLinkRouting.json', input)
  const review = p.getByRole('dialog', { name: 'Import Routes' })
  const list = review.getByRole('combobox')
  await expect(list).toHaveCount(5)
  await expect(list.nth(1)).toHaveValue(studio.id)
  await expect(list.nth(2)).toHaveValue('little')
  await expect(list.nth(3)).toHaveValue('')
  await expect(list.nth(4)).toHaveValue(studio.id)
  await expect(review.getByText('1 unsupported')).toBeVisible()
  await d.snap(info.outputPath('routes-import-review.png'))
  await list.nth(2).selectOption('')
  await list.nth(3).selectOption(personal.id)
  await list.nth(4).selectOption('current')
  expect((await d.snapshot()).settings.routes).toEqual(before.settings.routes)
  await review.getByRole('button', { name: 'Import 4 Routes' }).click()
  await expect(review).toHaveCount(0)
  expect(await readFile(file, 'utf8')).toEqual(JSON.stringify(input))
  await d.restart()
  const saved = (await d.snapshot()).settings
  expect(saved.routes).toEqual([
    before.settings.routes[0],
    expect.objectContaining({ pattern: d.url + 'next', match: 'equals', target: studio.id }),
    expect.objectContaining({ pattern: 'docs.arc.net', target: personal.id }),
  ])
  expect(saved.littleArc).toBe(false)
  expect(saved.defaultSpace).toBeUndefined()
  await d.page.evaluate(() => window.arc.request('command', { id: 'previousSpace' }))
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.space-name')).toHaveText('Studio')
})

test('reviewing a long route file retains a skipped rule across pages and Escape leaves the router alone', async ({
  desktop: d,
}) => {
  await d.skip()
  const before = (await d.snapshot()).settings
  await choose(d, 'StorableLinkRouting.json', {
    version: 1,
    rules: Array.from({ length: 21 }, (_, i) => rule('site' + i + '.example', little)),
    defaultDestination: recent,
  })
  const dialog = d.page.getByRole('dialog', { name: 'Import Routes' })
  const first = dialog.getByRole('combobox').first()
  await first.selectOption('')
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('combobox')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Previous' }).click()
  await expect(first).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Import 21 Routes' })).toBeVisible()
  await d.page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect((await d.snapshot()).settings.routes).toEqual(before.routes)
  expect((await d.snapshot()).settings.littleArc).toEqual(before.littleArc)
})
