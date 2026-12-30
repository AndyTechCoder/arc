import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { createWorkspace, openTab, tabById } from '../../src/shared/workspace'
import { THEMES } from '../../src/shared/themes'
import type { TodayGroup } from '../../src/shared/types'
import { optInMax } from './max'
import { pick } from './nativeMenu'

const names = ['Mars', 'Flights to Rome', 'Venus', 'Movie showtimes', 'Jupiter', 'Hotels in Rome']
async function setup(d: Desktop, count = 6, titles = names, groups: TodayGroup[] = []) {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.items = {}
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.tidyTabs = count === 6
  space.theme = { ...THEMES.Graphite, material: 'dark', appearance: 'dark', colors: ['#262838'] }
  space.pinned = []
  const ids = titles.slice(0, count).map((name, index) => {
    const tab = openTab(
      data,
      d.url + (index ? '?tab=' + index : ''),
      { spaceId: space.id, zone: 'today', index },
      name,
      !index,
    )
    tab.name = name
    if (groups[index]) tab.todayGroup = { ...groups[index] }
    if (index) tab.sleeping = true
    return tab.id
  })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  const grip = (await handle.boundingBox())!
  const x = grip.x + grip.width / 2
  const width = Number(await handle.getAttribute('aria-valuenow'))
  await p.mouse.move(x, 180)
  await p.mouse.down()
  await p.mouse.move(x + 347 - width, 180, { steps: 8 })
  await p.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '347')
  await expect(p.locator('.today .side-row.tab')).toHaveCount(count)
  return {
    ids,
    p,
    rule: p.locator('.space-list .rule').first(),
    button: p.getByRole('button', { name: 'Organize Today Tabs' }),
  }
}

test('Tidy appears with six Today tabs, sweeps the divider and makes an undoable rearrangement', async ({
  desktop: d,
}, info) => {
  const { ids, p, rule, button } = await setup(d, 5)
  await optInMax(d, 'Tidy Tabs')
  await rule.hover()
  await expect(button).toHaveCount(0)
  await d.open(d.url + '?tab=6')
  await d.ready('A postcard from Rome')
  await d.guest('document.title="Hotels in Rome";window.keepThis=54')
  const rows = p.locator('.today .side-row.tab')
  await expect(rows.first()).toContainText('Hotels in Rome')
  const before = (await d.snapshot()).spaces[0]
  const active = before.activeId
  await rule.hover()
  await expect(button).toBeVisible()
  const layout = await rule.boundingBox()
  const line = await rule.locator('i').boundingBox()
  expect(line!.x + line!.width).toBe(239)
  const separator = await rule.locator('.tidy-divider').boundingBox()
  expect(separator).toMatchObject({ x: 290.75, width: 0.5, height: 12.5 })
  const labels = await rule.evaluate((el) =>
    Array.from(el.querySelectorAll('button'), (b) => {
      const range = document.createRange()
      range.selectNodeContents(b.lastChild!)
      return range.getBoundingClientRect().x
    }),
  )
  expect(labels).toEqual([262, 301.5])
  await p.screenshot({ path: info.outputPath('tidy-offer.png') })
  await button.click()
  const sampled = await rule.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const ms: Record<string, number> = { height: rect.height, width: rect.width }
    for (const a of node.getAnimations({ subtree: true })) {
      if (a instanceof CSSAnimation && a.animationName.startsWith('tidy-')) {
        ms[a.animationName] = Number(a.effect!.getTiming().duration)
        a.pause()
        a.currentTime = 401
      }
    }
    return ms
  })
  expect(sampled).toMatchObject({
    height: layout?.height,
    width: layout?.width,
    'tidy-sweep': 900,
    'tidy-motion': 200,
    'tidy-grow': 400,
  })
  await p.screenshot({ path: info.outputPath('tidy-wave.png') })
  const headers = p.locator('.today-group')
  await expect(headers).toHaveText(['Travel', 'Planets', 'Movies'])
  await expect(button).toHaveCount(0)
  await expect(rows.locator('.row-title')).toHaveText([
    'Hotels in Rome',
    'Flights to Rome',
    'Mars',
    'Venus',
    'Jupiter',
    'Movie showtimes',
  ])
  const result = (await d.snapshot()).spaces[0]
  expect(result.activeId).toBe(active)
  expect(result.today).toEqual([active, ids[1], ids[0], ids[2], ids[4], ids[3]])
  expect(await d.guest('window.keepThis')).toBe(54)
  await p.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect(headers).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toEqual(before.today)
  await rule.hover()
  await expect(button).toBeVisible()
})

test('group headers retain links through relaunch, remove just the label or make a pinned folder and archive a group', async ({
  desktop: d,
}, info) => {
  const { ids, p, rule, button } = await setup(d)
  await rule.hover()
  await button.click()
  const headings = p.locator('.today-group')
  await expect(headings).toHaveText(['Planets', 'Travel', 'Movies'])
  await expect(rule).not.toHaveClass(/busy/)
  const planets = headings.first()
  await planets.hover()
  const rect = await planets.getByRole('heading').boundingBox()
  expect(rect?.x).toBeCloseTo(17, 0)
  expect((await planets.getByLabel('Create Folder').boundingBox())?.width).toBe(26)
  const first = p.locator('.today .side-row.tab').first()
  const headBox = await planets.boundingBox()
  const row = await first.boundingBox()
  expect(row!.y - headBox!.y).toBe(41)
  expect(row!.x).toBe(8)
  await p.screenshot({ path: info.outputPath('tidy-groups.png') })
  await d.guestClick('#link', [primary])
  await expect(p.locator('.today .side-row.tab')).toHaveCount(7)
  const data = await d.snapshot()
  const linked = data.spaces[0].today[1]
  expect(tabById(data, linked)?.todayGroup).toEqual(tabById(data, ids[0])?.todayGroup)
  expect(tabById(data, linked)?.referrerId).toBe(ids[0])
  await d.restart()
  const groups = d.page.locator('.today-group')
  await expect(groups).toHaveText(['Planets', 'Travel', 'Movies'])
  await pick(d, groups.last(), ['Remove header'])
  await expect(groups).toHaveText(['Planets', 'Travel'])
  await expect(d.page.locator('.today .side-row.tab')).toHaveCount(7)
  await groups.first().hover()
  await groups.first().getByLabel('Create Folder').click()
  const folder = d.page.getByTestId('folder').first()
  await expect(folder).toHaveAttribute('aria-label', 'Planets')
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await expect(d.page.locator('.pinned .side-row.tab')).toHaveCount(4)
  await expect(groups).toHaveText(['Travel'])
  await groups.hover()
  await groups.getByLabel('Close tab group').click()
  await expect(groups).toHaveCount(0)
  const end = await d.snapshot()
  expect(end.spaces[0].today).toEqual([ids[3]])
  expect(end.archive.map((a) => a.tab.id)).toEqual([ids[1], ids[5]])
  expect(end.spaces[0].activeId).toEqual(ids[0])
})

test('a move while Tidy is working invalidates the response and reduced motion still organizes', async ({
  desktop: d,
}) => {
  const { p, rule, button } = await setup(d)
  await rule.hover()
  await button.click()
  await d.guestKey('D', [primary])
  await expect(p.locator('.today .side-row.tab')).toHaveCount(5)
  await expect(rule).not.toHaveClass(/busy/)
  await expect(p.locator('.today-group')).toHaveCount(0)
  await d.guestKey('D', [primary])
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await rule.hover()
  await button.click()
  await expect(rule.locator('.tidy-wave')).toHaveCount(0)
  await expect(p.locator('.today-group')).toHaveText(['Planets', 'Travel', 'Movies'])
})

test('Tidy reuses the Travel heading for a new Rome page, leaves the page live and undoes only this pass', async ({
  desktop: d,
}) => {
  const { p, button, rule, ids } = await setup(d)
  await rule.hover()
  await button.click()
  const headings = p.locator('.today-group')
  await expect(headings).toHaveText(['Planets', 'Travel', 'Movies'])
  await expect(rule).not.toHaveClass(/busy/)
  const original = await d.snapshot()
  const group = tabById(original, ids[1])!.todayGroup!
  await d.open(d.url + '?museum=1')
  await d.ready('A postcard from Rome')
  await d.guest('window.liveDraft = "reservation";document.title="Rome museums"')
  await expect(p.locator('.today .side-row.current')).toContainText('Rome museums')
  const before = await d.snapshot()
  const added = before.spaces[0].activeId!
  expect(tabById(before, added)?.todayGroup).toBeUndefined()
  await rule.hover()
  await button.click()
  await expect(rule).not.toHaveClass(/busy/)
  await expect(headings).toHaveCount(3)
  const after = await d.snapshot()
  expect(tabById(after, added)?.todayGroup).toEqual(group)
  expect(after.spaces[0].activeId).toBe(added)
  expect(await d.guest('window.liveDraft')).toBe('reservation')
  await p.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  const undone = await d.snapshot()
  expect(undone.spaces[0].today).toEqual(before.spaces[0].today)
  expect(tabById(undone, added)?.todayGroup).toBeUndefined()
  expect(tabById(undone, ids[1])?.todayGroup).toEqual(group)
  await expect(headings).toHaveText(['Planets', 'Travel', 'Movies'])
})

test('a live title change invalidates a pending Tidy without moving the new document', async ({
  desktop: d,
}) => {
  const { p, rule, button } = await setup(d, 5)
  await optInMax(d, 'Tidy Tabs')
  await d.open(d.url + '?updated=1')
  await d.ready('A postcard from Rome')
  await d.guest('document.title="Hotels in Rome"')
  const current = p.locator('.today .side-row.current')
  await expect(current).toContainText('Hotels in Rome')
  const before = (await d.snapshot()).spaces[0].today
  await rule.hover()
  await button.click()
  await d.guest('document.title="Neptune"')
  await expect(current).toContainText('Neptune')
  await expect(rule).not.toHaveClass(/busy/)
  await expect(p.locator('.today-group')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toEqual(before)
  await rule.hover()
  await button.click()
  await expect(p.locator('.today-group')).toHaveText(['Planets', 'Travel', 'Movies'])
})

test('a folded group keeps its tabs and returns folded after relaunch', async ({ desktop: d }) => {
  const { p, rule, button } = await setup(d)
  await rule.hover()
  await button.click()
  const toggle = p.getByRole('button', { name: 'Travel', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(p.locator('.today .side-row.tab')).toHaveCount(4)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(6)
  await d.restart()
  const header = d.page.getByRole('button', { name: 'Travel', exact: true })
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(d.page.locator('.today .side-row.tab')).toHaveCount(4)
  await header.press('Enter')
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await expect(d.page.locator('.today .side-row.tab')).toHaveCount(6)
})

test('Tidy separates interleaved projects and Undo restores all six positions and the active draft', async ({
  desktop: d,
}) => {
  const titles = [
    'Project Atlas notes',
    'Project Beacon specs',
    'Project Cove notes',
    'Project Beacon notes',
    'Project Cove specs',
    'Project Atlas specs',
  ]
  const { p, button, rule, ids } = await setup(d, titles.length, titles)
  await d.guest('window.liveDraft = "in progress"')
  await rule.hover()
  await button.click()
  await expect(p.locator('.today-group')).toHaveText(['Project Atlas', 'Project Beacon', 'Project Cove'])
  await expect(button).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toEqual([ids[0], ids[5], ids[1], ids[3], ids[2], ids[4]])
  await d.guestKey('Z', [primary])
  await expect(p.locator('.today-group')).toHaveCount(0)
  const restored = (await d.snapshot()).spaces[0]
  expect(restored.today).toEqual(ids)
  expect(restored.activeId).toBe(ids[0])
  expect(await d.guest('window.liveDraft')).toBe('in progress')
  await rule.hover()
  await expect(button).toBeVisible()
})

test('Tidy reads unspaced Japanese and Chinese titles and preserves their group headings on restart', async ({
  desktop: d,
}) => {
  const titles = [
    '京都の紅葉の見頃',
    '北京地铁线路图',
    '鎌倉の海の写真',
    '京都の宿泊予約',
    '鎌倉の寺と神社',
    '北京旅游攻略',
  ]
  const { p, button, rule, ids } = await setup(d, titles.length, titles)
  await rule.hover()
  await button.click()
  const labels = ['京都', '北京', '鎌倉']
  await expect(p.locator('.today-group')).toHaveText(labels)
  const order = [ids[0], ids[3], ids[1], ids[5], ids[2], ids[4]]
  expect((await d.snapshot()).spaces[0].today).toEqual(order)
  await d.shutdown()
  await d.launch()
  await expect(d.page.locator('.today-group')).toHaveText(labels)
  expect((await d.snapshot()).spaces[0].today).toEqual(order)
})

test('Tidy keeps a folded namesake distinct and Undo restores only the new assignments', async ({
  desktop: d,
}) => {
  const dune: TodayGroup = { id: 'novel-a', title: 'Reading', color: 'blue' }
  const foundation: TodayGroup = { id: 'novel-b', title: 'Reading', color: 'purple' }
  const titles = [
    'Dune series',
    'Dune interviews',
    'Foundation artwork',
    'Foundation novels',
    'Foundation bibliography',
    'Dune cast',
  ]
  const { p, button, rule, ids } = await setup(d, 6, titles, [dune, dune, foundation, foundation])
  const second = p.locator('.today-group').nth(1).getByRole('button', { name: 'Reading', exact: true })
  await second.click()
  await expect(second).toHaveAttribute('aria-expanded', 'false')
  await rule.hover()
  await button.click()
  await expect(p.locator('.today .side-row.tab')).toHaveCount(3)
  await expect(second).toHaveAttribute('aria-expanded', 'false')
  const result = await d.snapshot()
  expect(tabById(result, ids[4])?.todayGroup).toEqual(foundation)
  expect(tabById(result, ids[5])?.todayGroup).toEqual(dune)
  expect(result.spaces[0].today).toEqual([ids[0], ids[1], ids[5], ids[2], ids[3], ids[4]])
  await d.guestKey('Z', [primary])
  await expect(p.locator('.today .side-row.tab')).toHaveCount(4)
  const restored = await d.snapshot()
  expect(restored.spaces[0].today).toEqual(ids)
  expect(tabById(restored, ids[2])?.todayGroup).toEqual(foundation)
  expect(tabById(restored, ids[4])?.todayGroup).toBeUndefined()
  await expect(second).toHaveAttribute('aria-expanded', 'false')
})

test('a late Undo request still restores the original Today order when the page saw the key first', async ({
  desktop: d,
}) => {
  const { p, button, rule, ids } = await setup(d)
  await rule.hover()
  await button.click()
  await expect(p.locator('.today-group').first()).toBeVisible()
  const id = await p
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  // The key and the browser's question travel independently. Simulate a
  // busy main process delivering the question several frames after the key.
  await d.app.evaluate(({ webContents }, id) => {
    const target = webContents.fromId(id)!
    const send = target.send.bind(target)
    target.send = (name, ...args) => {
      if (name !== 'arc:page-key') return send(name, ...args)
      target.send = send
      setTimeout(() => {
        if (!target.isDestroyed()) send(name, ...args)
      }, 120)
    }
  }, id)
  // The page consumes the first Redo. Its question can arrive before
  // the delayed Undo and must still match its own shifted key.
  await d.guest(`window.editKeys = []
    window.addEventListener('keydown', e => {
      if (e.code !== 'KeyZ') return
      window.editKeys.push(e.shiftKey)
      if (e.shiftKey && window.editKeys.length === 2) e.preventDefault()
    })
    true`)
  await d.guestKey('Z', [primary])
  await d.guestKey('Z', [primary, 'shift'])
  await expect.poll(() => d.guest('window.editKeys')).toEqual([false, true])
  await expect(p.locator('.today-group')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toEqual(ids)
  await d.guestKey('Z', [primary, 'shift'])
  await expect(p.locator('.today-group').first()).toBeVisible()
})
