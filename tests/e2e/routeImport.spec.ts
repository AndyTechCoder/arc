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
import { newSpace } from '../../src/shared/workspace'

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
  // Choosing an ordinary destination should not strand the imported
  // option while this editor is open.
  for (const select of [ruleMenu, fallback]) {
    await expect(select.locator('option[value="' + scope + '"]')).toHaveCount(1)
    await select.selectOption(scope)
    await expect(select).toHaveValue(scope)
  }
  await expect.poll(async () => (await d.snapshot()).settings.defaultLittleSpace).toBe(spaces[1].id)
  await ruleMenu.selectOption('little')
  await fallback.selectOption('little')
  await expect.poll(async () => (await d.snapshot()).settings.defaultLittleSpace).toBeUndefined()
  await preferences.keyboard.press('Escape')
  const trigger = preferences.getByRole('button', { name: 'Air Traffic Control…' })
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(ruleMenu).toHaveValue('little')
  await expect(ruleMenu.locator('optgroup')).toHaveCount(1)
  await expect(fallback.locator('optgroup')).toHaveCount(1)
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
  for (const [select, value] of [
    [destinations.first(), 'profile:' + studio],
    [destinations.nth(1), 'little-profile:' + studio],
    [fallback, 'little-profile:' + studio],
  ] as const) {
    await expect(select.locator('option[value="' + value + '"]')).toHaveCount(1)
    await select.selectOption(value)
    await expect(select).toHaveValue(value)
  }
  await expect.poll(async () => (await d.snapshot()).settings.defaultRouteProfile).toBe(studio)
  expect((await d.snapshot()).settings.routes.slice(0, 2).map((r) => r.profileId)).toEqual([
    studio,
    studio,
  ])
  await destinations.first().selectOption('current')
  await destinations.nth(1).selectOption('little')
  await fallback.selectOption('current')
  await expect.poll(async () => (await d.snapshot()).settings.defaultRouteProfile).toBeUndefined()
  await settings.close()
  await main.bringToFront()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(main.locator('.space-name')).toHaveText('Personal')
  expect(await d.guest("localStorage.getItem('test-scope')")).toBe('personal')
})

test('Air Traffic Control distinguishes identically named Spaces in two Profiles after reopening', async ({
  desktop: d,
}) => {
  await d.skip()
  const data = await d.snapshot()
  const [first, second] = data.spaces
  const studio = { ...data.profiles[0], id: crypto.randomUUID(), name: 'Studio', favorites: [] }
  data.profiles.push(studio)
  second.profileId = studio.id
  for (const space of [first, second]) {
    space.name = 'Inbox'
    space.icon = '📬'
  }
  data.settings.routes = [
    { id: crypto.randomUUID(), pattern: 'team.example', match: 'contains', target: second.id },
  ]
  data.settings.littleArc = true
  data.settings.defaultLittleSpace = first.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const main = d.page
  const opening = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Comma')
  const settings = await opening
  await settings.getByRole('tab', { name: 'Links' }).click()
  const trigger = settings.getByRole('button', { name: 'Air Traffic Control…' })
  await trigger.click()
  const target = settings.getByLabel('Open in', { exact: true }).first()
  const fallback = settings.getByLabel('Default destination')
  await expect(target.locator('option:checked')).toHaveText('📬 Inbox · Studio')
  await expect(fallback.locator('option:checked')).toHaveText(
    'Little Arc · Inbox · ' + data.profiles[0].name,
  )
  await target.selectOption(first.id)
  await fallback.selectOption('little:' + second.id)
  await settings.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(target.locator('option:checked')).toHaveText('📬 Inbox · ' + data.profiles[0].name)
  await expect(fallback.locator('option:checked')).toHaveText('Little Arc · Inbox · Studio')
  await expect.poll(async () => (await d.snapshot()).settings.defaultLittleSpace).toBe(second.id)
  expect((await d.snapshot()).settings.routes[0].target).toBe(first.id)
})

test('Air Traffic Control keeps focus, order and imported choices in a thousand routes', async ({
  desktop: d,
}) => {
  await d.skip()
  const data = await d.snapshot()
  const profileId = data.spaces[0].profileId
  while (data.spaces.length < 64) data.spaces.push(newSpace('Group ' + data.spaces.length, profileId))
  const lastSpace = data.spaces.at(-1)!.id
  data.settings.routes = Array.from({ length: 1000 }, (_, i) => ({
    id: crypto.randomUUID(),
    match: 'contains',
    pattern: 'rule-' + (i + 1) + '.example',
    target: lastSpace,
  }))
  const imported = data.settings.routes[910]
  imported.target = 'current'
  imported.profileId = profileId
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const opening = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const page = await opening
  await page.getByRole('tab', { name: 'Links' }).click()
  await page.getByRole('button', { name: 'Air Traffic Control…' }).click()
  const list = page.getByRole('list', { name: 'Routes' })
  const row = (n: number) => list.locator('[aria-posinset="' + n + '"]')
  const jump = async (n: number) => {
    await list.evaluate((el, n) => {
      el.scrollTop = (n - 1) * 76
    }, n)
    await expect(row(n).getByLabel('Route pattern')).toBeInViewport()
  }
  await expect(row(1)).toHaveAttribute('aria-setsize', '1000')
  expect(await list.evaluate((el) => el.scrollHeight)).toBe(76024)
  expect(await list.locator('option').count()).toBeLessThan(2000)
  await jump(911)
  const destination = row(911).getByLabel('Open in', { exact: true })
  await expect(destination).toHaveValue('profile:' + profileId)
  await destination.selectOption(lastSpace)
  const field = row(911).getByLabel('Route pattern')
  await field.fill('changes.example')
  await jump(16)
  await expect(field).toBeFocused()
  await field.press('End')
  await page.keyboard.type('/reviews')
  await expect(field).toHaveValue('changes.example/reviews')
  // Typing can scroll the edited rule back into view.
  await jump(16)
  await row(16).getByLabel('Route pattern').focus()
  await jump(43)
  await expect(row(911)).toHaveCount(0)
  await jump(911)
  await expect(destination).toHaveValue(lastSpace)
  await destination.selectOption('profile:' + profileId)
  await destination.focus()
  await jump(3)
  await page.keyboard.press('Tab')
  const up = row(912).getByLabel('Move route up')
  await expect(up).toBeFocused()
  await expect(up).toBeInViewport()
  await up.press('Enter')
  await expect(row(911).getByLabel('Route pattern')).toHaveValue('rule-912.example')
  await expect(row(912).getByLabel('Route pattern')).toHaveValue('changes.example/reviews')
  await page.getByRole('button', { name: 'New Route' }).click()
  const added = row(1001).getByLabel('Route pattern')
  await expect(added).toBeFocused()
  await expect(added).toBeInViewport()
  await row(1001).getByLabel('Delete Route').press('Enter')
  await expect(row(1000).getByLabel('Route pattern')).toBeFocused()
  await expect
    .poll(async () => (await d.snapshot()).settings.routes[911])
    .toMatchObject({
      id: imported.id,
      pattern: 'changes.example/reviews',
      profileId,
    })
})
