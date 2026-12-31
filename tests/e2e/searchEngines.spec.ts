import { test, expect, mod, type Desktop } from './browser'
import { searchAction } from './searchActions'

async function open(d: Desktop) {
  await d.skip()
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  const table = web.getByRole('table', { name: 'Search engines' })
  await expect(table).toBeVisible()
  return {
    web,
    table,
    dialog: web.getByRole('dialog'),
    filter: web.getByRole('searchbox', { name: 'Filter sites on page' }),
  }
}

test('the engine table and editor use Chromium spacing and fit a single pane', async ({
  desktop: d,
}, info) => {
  const { web, table, dialog, filter } = await open(d)
  const p = d.page
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  const resize = (width: number) =>
    session.send('Emulation.setDeviceMetricsOverride', {
      width: width + gap[0],
      height: 840 + gap[1],
      deviceScaleFactor: 1,
      mobile: false,
    })
  try {
    await resize(1266)
    await expect(web).toHaveAttribute('data-compact', 'false')
    await web.evaluate(async (el) => {
      await el.ownerDocument.fonts.ready
    })
    await web.screenshot({ path: info.outputPath('search-engines.png'), animations: 'disabled' })
    const geometry = () =>
      web.evaluate((el) => {
        const root = el.getBoundingClientRect()
        const box = (s: string) => {
          const r = el.querySelector(s)!.getBoundingClientRect()
          return [r.left - root.left, r.top - root.top, r.width, r.height].map(Math.round)
        }
        return {
          table: box('.ws-engine-list [role=row]'),
          first: box('.ws-engine-list [role=row]+[role=row]'),
          radio: box('.ws-shortcut-keys input'),
          filter: box('.ws-cookie-filter input'),
        }
      })
    const g = await geometry()
    expect(g.table.slice(2)).toEqual([636, 40])
    expect(g.first).toEqual([g.table[0], g.table[1] + 40, 636, 49])
    expect(g.radio[0] - g.table[0]).toBe(36)
    expect(g.radio.slice(2)).toEqual([16, 16])
    expect(g.filter[0] + g.filter[2]).toBe(g.table[0] + 636)
    if (process.platform === 'linux') {
      expect(g.radio[1]).toBe(256)
      expect(g.first[1]).toBe(472)
    }
    const more = table.getByRole('button', { name: 'More actions for Bing (bing.com)' })
    await more.click()
    const menu = web.getByRole('menu')
    const first = menu.getByRole('menuitem', { name: 'Make default' })
    const del = menu.getByRole('menuitem', { name: 'Delete' })
    await expect(first).toBeFocused()
    const b = (await more.boundingBox())!
    const area = (await menu.boundingBox())!
    expect([area.width, area.height]).toEqual([128, 88])
    expect(Math.abs(area.x + area.width - b.x - b.width)).toBeLessThan(1)
    expect(Math.abs(area.y - b.y - 22)).toBeLessThan(1)
    await first.press('ArrowDown')
    await expect(del).toBeFocused()
    await del.press('Escape')
    await expect(more).toBeFocused()
    const google = table.getByRole('button', { name: 'Edit Google (google.com)' })
    await google.click()
    await expect(dialog).toHaveAccessibleName('Edit search engine')
    await web.screenshot({ path: info.outputPath('search-editor.png'), animations: 'disabled' })
    const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
    await expect(name).toBeFocused()
    await expect(dialog.getByRole('textbox', { name: /URL with/ })).toBeDisabled()
    const dBox = (await dialog.boundingBox())!
    const surface = (await web.boundingBox())!
    expect([dBox.width, dBox.height]).toEqual([512, 356])
    expect([dBox.x - surface.x, dBox.y - surface.y]).toEqual([377, 242])
    await name.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(google).toBeFocused()
    await filter.fill('youtube')
    await expect(web.getByRole('table', { name: 'Site search' }).getByRole('row')).toHaveCount(2)
    await expect(web.getByText('youtube.com', { exact: true })).toBeVisible()
    await filter.press('Escape')
    await expect(filter).toHaveValue('')
    await resize(360)
    await expect(web).toHaveAttribute('data-compact', 'true')
    await expect
      .poll(() =>
        web.evaluate(
          (el) => el.querySelector('main')!.scrollWidth - el.querySelector('main')!.clientWidth,
        ),
      )
      .toBe(0)
    await web.screenshot({ path: info.outputPath('search-narrow.png'), animations: 'disabled' })
    await web.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(dialog).toHaveAccessibleName('Add site search')
    await expect(dialog.getByRole('button', { name: 'Add' })).toBeDisabled()
    await web.screenshot({ path: info.outputPath('search-new-narrow.png'), animations: 'disabled' })
    await expect.poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('renaming a built-in engine preserves its endpoint and gives the Command Bar an editable shortcut', async ({
  desktop: d,
}) => {
  const { table, dialog } = await open(d)
  await table.getByRole('button', { name: 'Edit Google (google.com)' }).click()
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
  const key = dialog.getByRole('textbox', { name: 'Shortcut', exact: true })
  const save = dialog.getByRole('button', { name: 'Save' })
  await name.fill('Mountain')
  await key.fill('github.com')
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('already in use')
  await key.fill('MTN')
  await save.click()
  await expect(table.getByText('Mountain (Default)')).toBeVisible()
  await expect(table.getByRole('button', { name: 'More actions for Mountain (mtn)' })).toBeDisabled()
  await d.restart()
  const p = d.page
  await expect(p.getByText('Mountain (Default)')).toBeVisible()
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.engine).toBe('Google')
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle(
        'https',
        () => new Response('<title>City Index</title>', { headers: { 'content-type': 'text/html' } }),
      )
  }, profile.id)
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await field.fill('mtn')
  await expect(p.locator('.site-hint')).toContainText('Mountain')
  await field.press('Tab')
  await field.fill('civic gardens')
  await field.press('Enter')
  await d.ready('City Index')
  expect(await d.guest('location.href')).toBe('https://www.google.com/search?q=civic%20gardens')
  await p.keyboard.press(mod + '+t')
  await field.fill('mtn')
  await field.press('Tab')
  await field.fill('civic')
  await expect(field).toHaveValue('civic gardens')
  await field.press('Escape')
  const opening = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Comma')
  const prefs = await opening
  await prefs.getByRole('tab', { name: 'Profiles' }).click()
  const choice = prefs.getByLabel('Search engine', { exact: true })
  await expect(choice).toHaveValue('Google')
  await expect(choice.locator('option:checked')).toHaveText('Mountain')
})

test('deleting a different engine removes its keyword, survives relaunch and keeps the selected engine', async ({
  desktop: d,
}) => {
  const { table, dialog } = await open(d)
  const more = (id: string) => table.getByRole('button', { name: 'More actions for ' + id })
  await searchAction(more('Bing (bing.com)'), 'Make default')
  await expect(table.getByText('Bing (Default)')).toBeVisible()
  await searchAction(more('Google (google.com)'), 'Delete')
  await expect(dialog).toHaveAccessibleName('Delete search engine')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(more('Google (google.com)')).toHaveCount(0)
  await d.restart()
  const p = d.page
  await expect(p.getByText('Bing (Default)')).toBeVisible()
  await expect(p.getByRole('button', { name: 'Edit Google (google.com)' })).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  await p.locator('.command input').fill('google.com')
  await expect(p.locator('.site-hint')).toHaveCount(0)
  await p.locator('.command input').press('Escape')
  await d.open('arc://settings/resetProfileSettings')
  const reset = p.getByRole('dialog', { name: 'Reset settings?' })
  await reset.getByRole('button', { name: 'Reset settings', exact: true }).click()
  await expect(reset).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).profiles[0].engine).toBe('Google')
  expect((await d.snapshot()).profiles[0].engineAliases).toBeUndefined()
  await d.open('arc://settings/searchEngines')
  await expect(p.getByText('Google (Default)')).toBeVisible()
})

test('clicking the editor backdrop pulses the panel and keeps its selection', async ({ desktop: d }) => {
  const { web, table, dialog } = await open(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await table.getByRole('button', { name: 'Edit Google (google.com)' }).click()
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
  const press = (button: number) =>
    dialog.evaluate((panel, button) => {
      const event = new PointerEvent('pointerdown', { button, bubbles: true, cancelable: true })
      panel.parentElement!.dispatchEvent(event)
      const animations = panel.getAnimations()
      const effect = animations.at(-1)?.effect as KeyframeEffect | undefined
      const frames = effect?.getKeyframes().map((f) => [f.offset, f.transform])
      const timing = effect?.getTiming()
      animations.forEach((a) => a.cancel())
      return {
        prevented: event.defaultPrevented,
        frames,
        duration: timing?.duration,
        easing: timing?.easing,
      }
    }, button)
  expect(await press(2)).toMatchObject({ prevented: false, frames: undefined })
  expect(await press(0)).toEqual({
    prevented: true,
    frames: [
      [0, 'scale(1)'],
      [0.4, 'scale(1.02)'],
      [0.6, 'scale(1.02)'],
      [1, 'scale(1)'],
    ],
    duration: 180,
    easing: 'ease-in-out',
  })
  await name.selectText()
  await web.locator('.ws-shade').click({ position: { x: 16, y: 20 } })
  await expect(name).toBeFocused()
  expect(await name.evaluate((n: HTMLInputElement) => [n.selectionStart, n.selectionEnd])).toEqual([
    0, 6,
  ])
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await dialog.evaluate((el) => el.getAnimations().forEach((a) => a.cancel()))
  expect(await press(0)).toMatchObject({ prevented: true, frames: undefined })
  await name.press('Escape')
  await expect(dialog).toHaveCount(0)
})
