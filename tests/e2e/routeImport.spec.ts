import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectId, projectSpace, routing, rule, little, recent, named } from '../arcRoutes'
import { applicationAction } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'
import { addStudioProfile } from './studio'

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

test('Little Arc imports a Space-bound Profile for typed and external links until the route is changed', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const { spaces } = await d.snapshot()
  const scope = 'little:' + spaces[1].id
  await d.page.evaluate(async (id) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['spaces', 1, 'arcSpaceId'], value: id }])
  }, projectId.toLowerCase())
  await d.restart()
  const target = { littleArc: named(projectId).space }
  await choose(d, 'StorableLinkRouting.json', {
    version: 1,
    rules: [rule(d.url + 'next', target)],
    defaultDestination: target,
  })
  const review = d.page.getByRole('dialog', { name: 'Import Routes' })
  const rows = review.getByRole('combobox')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveValue(scope)
  await expect(rows.last()).toHaveValue(scope)
  await expect(rows.first().locator('option:checked')).toContainText('Work · Studio')
  await d.snap(info.outputPath('little-route-import.png'))
  await review.getByRole('button', { name: 'Import 2 Routes' }).click()
  await expect(review).toHaveCount(0)
  await d.restart()
  const main = d.page
  const visit = async (typed: boolean, expected: string) => {
    const opened = d.app.waitForEvent('window')
    if (typed) await d.open(d.url + 'next')
    else
      await d.app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), d.url)
    d.page = await opened
    await d.ready(typed ? 'Italian Gardens' : 'Hotel de Russie')
    await expect(d.page.locator('.little-profile')).toHaveText(expected)
    const result = await d.page.evaluate(
      async () => (await window.arc.request('bootstrap', undefined)).options,
    )
    expect(result.profileId).toBe(spaces[expected === 'Studio' ? 1 : 0].profileId)
    await d.page.close()
    d.page = main
    await main.bringToFront()
    await expect(main.locator('.space-name')).toHaveText('Personal')
  }
  await visit(true, 'Studio')
  await visit(false, 'Studio')
  const opened = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Comma')
  const preferences = await opened
  await preferences.getByRole('tab', { name: 'Links' }).click()
  await preferences.getByRole('button', { name: 'Air Traffic Control…' }).click()
  const ruleMenu = preferences.getByLabel('Open in', { exact: true }).first()
  await expect(ruleMenu).toHaveValue(scope)
  const fallback = preferences.getByLabel('Default destination')
  await expect(fallback).toHaveValue(scope)
  await ruleMenu.selectOption('little')
  await fallback.selectOption('little')
  await expect.poll(async () => (await d.snapshot()).settings.defaultLittleSpace).toBeUndefined()
  await preferences.keyboard.press('Escape')
  await preferences.close()
  await main.bringToFront()
  await visit(true, 'Default')
  await visit(false, 'Default')
})
