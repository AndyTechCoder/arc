import { writeFile } from 'node:fs/promises'
import { sampleEntrance } from './entrance'
import { join } from 'node:path'
import { createWorkspace, newProfile, newSpace } from '../../src/shared/workspace'
import { test, expect, type Desktop } from './browser'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'

async function profiles(d: Desktop) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const [home, work] = data.spaces
  const studio = newProfile('Studio')
  data.profiles.push(studio)
  work.profileId = studio.id
  work.name = 'Space 1'
  work.icon = ''
  data.spaces.push(newSpace('Reading', home.profileId))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
}

test('moving a tab between Profiles warns before discarding a draft and only remembers an approved move', async ({
  desktop: d,
}, info) => {
  await profiles(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const prompt = p.getByRole('dialog', { name: 'Move tab to Space 1?' })
  const skip = prompt.getByRole('checkbox', { name: 'Don’t ask again' })
  const move = () => pick(d, p.locator('.today .side-row.current'), ['Move to', 'Space 1'])
  const warning = async () => (await d.snapshot()).settings.warnBeforeProfileMove
  const moved = async () => (await d.snapshot()).spaces[1].today.length
  await d.guest(
    'document.querySelector("input").value="Send the slides on Friday";localStorage.setItem("workspace","home")',
  )
  await move()
  await expect(prompt).toContainText(
    'Space 1 is using a different Profile, so you might get logged out or lose your progress in this tab.',
  )
  await expect(skip).not.toBeChecked()
  const reveal = await sampleEntrance(prompt, [0, 0.5])
  expect(reveal.duration).toBeCloseTo(185, 1)
  expect(reveal.frames[0]).toMatchObject({ opacity: 0, scale: 1, y: -7 })
  expect(reveal.frames[1].scale).toBe(1)
  await skip.check()
  await expect(prompt).toHaveCSS('opacity', '1')
  expect(await prompt.boundingBox()).toMatchObject({ width: 450, height: 324 })
  if (process.env.ARC_DETAIL_SAMPLES) await d.snap(info.outputPath('profile-move.png'))
  await p.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  expect(await warning()).toBe(true)
  expect(await moved()).toBe(0)
  expect(await d.guest('document.querySelector("input").value')).toBe('Send the slides on Friday')
  await move()
  await expect(skip).not.toBeChecked()
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  expect(await moved()).toBe(0)
  await move()
  await skip.check()
  await expect(prompt.getByRole('button', { name: 'Move it' })).toBeEnabled()
  await p.keyboard.press('Enter')
  await expect(prompt).toHaveCount(0)
  await expect.poll(moved).toBe(1)
  await expect.poll(warning).toBe(false)
  await p.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await p.locator('.today .side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('localStorage.getItem("workspace")')).toBeNull()
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  await d.restart()
  expect(await warning()).toBe(false)
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:1' }))
  await d.open()
  await d.ready('Hotel de Russie')
  await pick(d, d.page.locator('.today .side-row.current'), ['Move to', 'Space 1'])
  await expect.poll(moved).toBe(2)
  await expect(d.page.locator('.dialog-sheet')).toHaveCount(0)
})

test('moving between Spaces in one Profile preserves a live draft without a warning', async ({
  desktop: d,
}) => {
  await profiles(d)
  await d.guest('document.querySelector("input").value="Same profile"')
  await pick(d, d.page.locator('.today .side-row.current'), ['Move to', 'Reading'])
  await expect.poll(async () => (await d.snapshot()).spaces[2].today.length).toBe(1)
  await expect(d.page.locator('.dialog-sheet')).toHaveCount(0)
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:3' }))
  await d.page.locator('.today .side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Same profile')
})

test('Little Arc can cancel a Profile change and open only the address in the selected Space', async ({
  desktop: d,
}) => {
  await profiles(d)
  const main = d.page
  const created = d.app.waitForEvent('window')
  await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url + 'next')
  const little = await created
  d.page = little
  await d.ready('Italian Gardens')
  await d.guest('document.querySelector("input").value="Little draft"')
  const choose = async () => {
    await little.getByLabel('Choose Space').click()
    await little.getByLabel('Search Spaces').fill('Space 1')
    await little.locator('.open-in-menu .highlight').click()
  }
  const prompt = little.getByRole('dialog', { name: 'Move tab to Space 1?' })
  await choose()
  await prompt.getByRole('checkbox').check()
  await little.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  expect(await d.guest('document.querySelector("input").value')).toBe('Little draft')
  await choose()
  await expect(prompt.getByRole('checkbox')).not.toBeChecked()
  const closed = little.waitForEvent('close')
  await prompt.getByRole('button', { name: 'Move it' }).click()
  await closed
  d.page = main
  await expect(main.locator('.space-name')).toHaveText('Space 1')
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  expect((await d.snapshot()).settings.warnBeforeProfileMove).toBe(true)
})

test('moving an entire Blank Window asks once and commits the choice to the regular browser', async ({
  desktop: d,
}) => {
  await profiles(d)
  const main = d.page,
    dest = (await d.snapshot()).spaces[1].id
  const created = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('command', { id: 'blank' }))
  const blank = await created
  const field = blank.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill(d.url)
  await blank.keyboard.press('Enter')
  d.page = blank
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const move = () =>
    blank
      .evaluate((spaceId) => window.arc.request('transferTabs', { spaceId }), dest)
      .catch((error) => {
        if (!blank.isClosed()) throw error
      })
  const prompt = blank.getByRole('dialog', { name: 'Move tabs to Space 1?' })
  const first = move()
  await prompt.getByRole('checkbox').check()
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  expect(await first).toBe(false)
  await expect(blank.locator('.today .side-row.tab')).toHaveCount(2)
  const closed = blank.waitForEvent('close')
  const second = move()
  await prompt.getByRole('checkbox').check()
  await prompt.getByRole('button', { name: 'Move them' }).click()
  await Promise.all([closed, second])
  d.page = main
  await expect(main.locator('.space-name')).toHaveText('Space 1')
  await expect.poll(async () => (await d.snapshot()).spaces[1].today.length).toBe(2)
  await expect.poll(async () => (await d.snapshot()).settings.warnBeforeProfileMove).toBe(false)
})

test('a pending Profile move cannot follow a changed document or dismiss a Space draft on Escape', async ({
  desktop: d,
}) => {
  await profiles(d)
  const p = d.page
  const row = p.locator('.today .side-row.current')
  await pick(d, row, ['Move to', 'Space 1'])
  const sheet = p.locator('dialog.profileMove')
  await sheet.getByRole('checkbox').check()
  // The document can still navigate while a browser sheet is open.
  await d.guest('history.pushState(null,"","#new-document");true')
  await expect
    .poll(async () => {
      const s = await d.snapshot()
      const item = s.items[s.spaces[0].today[0]]
      return item?.kind === 'tab' ? item.pages[0].url : ''
    })
    .toContain('#new-document')
  await sheet.getByRole('button', { name: 'Move it' }).click()
  await expect(sheet).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].today).toHaveLength(0)
  expect((await d.snapshot()).settings.warnBeforeProfileMove).toBe(true)
  await pick(d, row, ['Move to', 'New Space…'])
  const field = p.getByLabel('Space name', { exact: true })
  await field.fill('Photography')
  await p.locator('#new-space-profile').selectOption({ label: 'Studio' })
  const create = p.getByRole('button', { name: 'Create Space', exact: true })
  await create.click()
  await expect(sheet).toHaveAccessibleName('Move tab to Photography?')
  await p.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(field).toHaveValue('Photography')
  expect((await d.snapshot()).spaces).toHaveLength(3)
  await create.click()
  await sheet.getByRole('button', { name: 'Move it' }).click()
  await expect(p.locator('.space-name')).toHaveText('Photography')
  const s = await d.snapshot()
  expect(s.spaces[3].today).toHaveLength(1)
  expect(s.spaces[3].profileId).toBe(s.profiles[1].id)
  expect(s.spaces[0].today).toHaveLength(0)
})
test('moving an internal page keeps the section but leaves its searches and Back list in the original Profile', async ({
  desktop: d,
}) => {
  await profiles(d)
  const p = d.page
  await d.open('arc://history/?q=Italian')
  const history = p.locator('.web-history')
  await expect(history.getByRole('searchbox')).toHaveValue('Italian')
  await expect(history.getByRole('row')).toHaveCount(1)
  await history.getByRole('tab', { name: 'By group' }).click()
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  await expect(back).toBeEnabled()
  await pick(d, p.locator('.today .side-row.current'), ['Move to', 'Space 1'])
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const prompt = p.getByRole('dialog', { name: 'Move tab to Space 1?' })
  await prompt.getByRole('button', { name: 'Move it' }).click()
  await expect(prompt).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).spaces[1].today.length).toBe(1)
  await p.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await p.locator('.today .side-row.tab').filter({ hasText: 'History' }).click()
  await expect(history).toHaveAttribute('data-view', 'grouped')
  await expect(history.locator('input[aria-label="Search history"]')).toHaveValue('')
  await expect(history.getByRole('row')).toHaveCount(0)
  await expect(back).toBeDisabled()
})

test('Blank Window follows the originating Profile even after another window changes Spaces', async ({
  desktop: d,
}, info) => {
  await profiles(d)
  const main = d.page
  const data = await d.snapshot()
  const studio = data.profiles[1].id
  const home = data.spaces[0]
  await d.guest('localStorage.setItem("project", "home")')
  await main.getByRole('button', { name: 'Switch to Space 1', exact: true }).click()
  await expect(main.locator('.space-name')).toHaveText('Space 1')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await d.guest('localStorage.getItem("project")')).toBeNull()
  await d.guest('localStorage.setItem("project", "studio")')

  async function blank() {
    await focusNativeWindow(d, d.page)
    const created = d.app.waitForEvent('window')
    await applicationAction(d, 'blank')
    d.page = await created
    await expect(d.page.locator('.blank-header')).toContainText('This Window')
    const state = await d.snapshot()
    expect(state.profiles.map((p) => p.id)).toEqual([studio])
    expect(state.spaces[0].profileId).toBe(studio)
    expect(state.spaces[0].today).toHaveLength(0)
    await d.enter(d.url + 'next')
    await d.ready('Italian Gardens')
    expect(await d.guest('localStorage.getItem("project")')).toBe('studio')
    return d.page
  }
  const first = await blank()
  await d.snap(info.outputPath('studio-blank-window.png'))
  await focusNativeWindow(d, main)
  await main.getByRole('button', { name: 'Switch to ' + home.name, exact: true }).click()
  await expect(main.locator('.space-name')).toHaveText(home.name)
  const second = await blank()
  expect(second).not.toBe(first)
  await d.guest('localStorage.setItem("project","updated")')
  d.page = first
  expect(await d.guest('localStorage.getItem("project")')).toBe('updated')
  d.page = main
  await d.ready('Italian Gardens')
  expect(await d.guest('localStorage.getItem("project")')).toBe('home')
  expect((await d.snapshot()).spaces.map((s) => s.today.length)).toEqual([1, 1, 0])
})
