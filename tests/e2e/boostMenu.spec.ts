import type { Locator } from 'playwright'
import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

type Observed = typeof Electron.Menu & { observed?: Record<string, boolean> }

async function actions(d: Desktop, title: Locator) {
  await d.app.evaluate(({ Menu }) => {
    const host = Menu as Observed
    delete host.observed
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = popup
      host.observed = Object.fromEntries(
        this.items.filter((item) => item.label).map((item) => [item.label, item.enabled]),
      )
      options?.callback?.()
    }
  })
  await title.click()
  const read = () => d.app.evaluate(({ Menu }) => (Menu as Observed).observed)
  await expect.poll(read).toBeDefined()
  return read()
}

test('the first edit unlocks Boost menu actions and resetting keeps the saved design', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const site = p.locator('.dev-toolbar').getByLabel('Site Settings')
  await site.click()
  await p.getByLabel('New Boost', { exact: true }).click()
  const editor = p.locator('.boost-editor')
  const title = editor.locator('.boost-title')
  const states = (saved: boolean, edited: boolean) => ({
    'Rename this Boost…': saved,
    Shuffle: true,
    'Reset all Edits': edited,
    'Delete this Boost': saved,
    'All Boosts…': true,
  })
  await expect(editor).toBeVisible()
  expect(await actions(d, title)).toEqual(states(false, false))
  const tiles = editor.locator('.boost-fonts button')
  const family = () => d.guest<string>('getComputedStyle(document.body).fontFamily')
  const original = await family()
  await tiles.nth(1).click()
  await expect.poll(family).toContain('Helvetica Neue')
  expect(await actions(d, title)).toEqual(states(true, true))
  await tiles.last().click()
  await expect.poll(family).toContain('Wingdings')
  await tiles.last().click()
  await expect.poll(family).toBe(original)
  expect(await actions(d, title)).toEqual(states(true, false))
  await pick(d, title, ['Rename this Boost…'], false, 'left')
  const name = editor.getByLabel('Boost name')
  await name.fill('Weekend')
  await name.press('Enter')
  await expect(title).toHaveText('Weekend')
  const id = (await d.snapshot()).boosts[0].id
  await pick(d, title, ['Shuffle'], false, 'left')
  await expect.poll(async () => (await d.snapshot()).boosts[0].strength).toBeDefined()
  expect(await actions(d, title)).toEqual(states(true, true))
  await pick(d, title, ['Reset all Edits'], false, 'left')
  await expect.poll(family).toBe(original)
  expect(await actions(d, title)).toEqual(states(true, false))
  await editor.getByLabel('Done', { exact: true }).click()
  expect((await d.snapshot()).boosts).toMatchObject([
    { id, name: 'Weekend', font: '', case: 'none', size: 100, enabled: true },
  ])
  await site.click()
  await p.getByLabel('Edit Weekend').click()
  expect(await actions(d, title)).toEqual(states(true, false))
})
