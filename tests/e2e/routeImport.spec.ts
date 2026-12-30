import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  projectId,
  projectSpace,
  routing,
  rule,
  little,
  recent,
  named,
  profileDestination,
} from '../arcRoutes'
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
  // Two relaunches, four Little Arc windows and a trip through Settings.
  // Leave the shorter per-navigation and locator deadlines in place.
  test.setTimeout(75_000)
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

test('direct Profile routes require a choice for a standalone file and retain it across restarts', async ({
  desktop: d,
}, info) => {
  // A relaunch, a Settings window and three independent Little Arc visits.
  test.setTimeout(75_000)
  await d.skip()
  await addStudioProfile(d)
  const studio = (await d.snapshot()).spaces[1].profileId
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.guest("localStorage.setItem('test-scope','personal')")
  const profile = { custom: { _0: { directoryBasename: 'Studio', machineID: 'unneeded' } } }
  await choose(d, 'StorableLinkRouting.json', {
    version: 1,
    rules: [
      rule(d.url + 'next#Été', profileDestination(profile)),
      rule(d.url + 'elsewhere', profileDestination(profile, true)),
    ],
    defaultDestination: profileDestination({ default: true }, true),
  })
  const review = d.page.getByRole('dialog', { name: 'Import Routes' })
  const menus = review.getByRole('combobox')
  await expect(menus).toHaveCount(3)
  for (const menu of await menus.all()) await expect(menu).toHaveValue('')
  await expect(review).not.toContainText('unneeded')
  await expect(review.getByRole('button', { name: /Import .*Routes/ })).toBeDisabled()
  await menus.first().selectOption({ label: 'Profile · Studio' })
  await menus.nth(1).selectOption({ label: 'Little Arc · Studio' })
  await menus.last().selectOption({ label: 'Little Arc · Studio' })
  await d.snap(info.outputPath('profile-route-import.png'))
  await review.getByRole('button', { name: 'Import 3 Routes' }).click()
  await expect(review).toHaveCount(0)
  await d.restart()
  const main = d.page
  await d.ready('Hotel de Russie')
  const prefs = (await d.snapshot()).settings
  expect(prefs.defaultRouteProfile).toBe(studio)
  expect(prefs.routes[0]).toMatchObject({ target: 'current', profileId: studio })
  expect(prefs.routes[1]).toMatchObject({ target: 'little', profileId: studio })
  const visit = async (external: boolean, value: string | null) => {
    const opening = d.app.waitForEvent('window', { timeout: 7500 })
    if (external)
      await d.app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), d.url)
    else await d.open(d.url + 'elsewhere')
    d.page = await opening
    await expect(d.page.locator('.little-profile')).toHaveText('Studio')
    await d.ready(external ? 'Hotel de Russie' : 'Around Rome')
    expect(await d.guest("localStorage.getItem('test-scope')")).toBe(value)
    const closed = d.page.waitForEvent('close')
    const native = await d.app.browserWindow(d.page)
    await native.evaluate((win) => win.close())
    await closed
    await native.dispose()
    d.page = main
    await main.bringToFront()
  }
  await visit(true, null)
  // Incoming Chromium spelling, including percent-encoded accented text.
  await d.open(d.url + 'next#%C3%A9t%C3%A9')
  await d.ready('Italian Gardens')
  await expect(main.locator('.space-name')).toHaveText('Work')
  expect(await d.guest('location.hash')).toBe('#%C3%A9t%C3%A9')
  expect(await d.guest("localStorage.getItem('test-scope')")).toBeNull()
  await d.guest("localStorage.setItem('test-scope','studio')")
  await main.evaluate(() => window.arc.request('command', { id: 'previousSpace' }))
  await expect(main.locator('.space-name')).toHaveText('Personal')
  await visit(false, 'studio')
  await visit(true, 'studio')
  const opening = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Comma')
  const settings = await opening
  await settings.getByRole('tab', { name: 'Links' }).click()
  await settings.getByRole('button', { name: 'Air Traffic Control…' }).click()
  const destinations = settings.getByLabel('Open in', { exact: true })
  await expect(destinations.first()).toHaveValue('profile:' + studio)
  await expect(destinations.nth(1)).toHaveValue('little-profile:' + studio)
  const fallback = settings.getByLabel('Default destination')
  await expect(fallback).toHaveValue('little-profile:' + studio)
  await destinations.first().selectOption('current')
  await destinations.nth(1).selectOption('little')
  await fallback.selectOption('current')
  await expect.poll(async () => (await d.snapshot()).settings.defaultRouteProfile).toBeUndefined()
  expect((await d.snapshot()).settings.routes.some((r) => r.profileId)).toBe(false)
  await settings.close()
  await main.bringToFront()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(main.locator('.space-name')).toHaveText('Personal')
  expect(await d.guest("localStorage.getItem('test-scope')")).toBe('personal')
})
