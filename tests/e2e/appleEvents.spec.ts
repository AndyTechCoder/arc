import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, makeFolder, MAX_FAVORITES, openTab } from '../../src/shared/workspace'
import { buildFixture } from './macFixture'
import { applicationAction } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

// This is the decoded public event format, passed entirely inside the
// isolated app. Native descriptor tests also run on the Mac job.
type Spec = Record<string, unknown>
const spec = (want: string, seld: unknown, from: Spec | null = null, form = 'indx') => ({
  $: 'obj ',
  want,
  seld,
  from,
  form,
})
const front = spec('WiND', 'firs')
const space = (name: string) => spec('sPaC', name, front, 'name')
const prop = (seld: string, from: Spec = front) => spec('prop', seld, from, 'prop')
const tab = prop('acTa')
const all = spec('tAbB', 'all ', front)
function send(d: Desktop, command: string, target: Spec | null = null, extra: Spec = {}) {
  return d.app.evaluate(
    ({ app }, body) =>
      new Promise<{ value?: unknown; error?: string; code?: number }>((resolve, reject) => {
        if (!(app as NodeJS.EventEmitter).emit('test-apple-event', body, resolve))
          reject(Error('No listener'))
      }),
    { token: 1, command, '----': target, ...extra },
  )
}
async function get(d: Desktop, target: Spec) {
  const response = await send(d, 'coregetd', target)
  if (response.error) throw new Error(response.error)
  return response.value
}
function asSpec(result: unknown): Spec {
  const entry = result as { ref: string; id: string; parent?: unknown }
  return spec(entry.ref, entry.id, entry.parent ? asSpec(entry.parent) : null, 'ID  ')
}

test('scripts read the selected Space first, create, change, select and close using stable tab identities', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await get(d, prop('pnam', tab))).toBe('Hotel de Russie')
  expect(await get(d, prop('URL ', tab))).toBe(d.url)
  expect(await get(d, prop('loca', tab))).toBe('unpinned')
  const original = asSpec(await get(d, tab))
  const result = await send(d, 'corecrel', null, {
    subj: space('Work'),
    kocl: 'tAbB',
    prdt: { $: 'reco', 'URL ': d.url + 'next' },
  })
  expect(result.value).toMatchObject({ ref: 'tAbB', parent: { ref: 'sPaC' } })
  const created = asSpec(result.value)
  await d.ready('Italian Gardens')
  expect(await get(d, prop('pnam', prop('acSp')))).toBe('Work')
  expect(await get(d, prop('URL ', spec('tAbB', 1, front)))).toBe(d.url + 'next')
  expect(await get(d, prop('URL ', all))).toContain(d.url)
  expect(await get(d, prop('pnam', original))).toBe('Hotel de Russie')
  expect(
    await send(d, 'coresetd', prop('URL ', created), { data: d.url + 'elsewhere' }),
  ).not.toHaveProperty('error')
  await d.ready('Around Rome')
  await send(d, 'CrSuBack', created)
  await d.ready('Italian Gardens')
  await send(d, 'CrSuFwd ', created)
  await d.ready('Around Rome')
  await send(d, 'SpaFocus', space('Personal'))
  await d.ready('Hotel de Russie')
  await send(d, 'CrSelect', created)
  await d.ready('Around Rome')
  await send(d, 'coreclos', created)
  expect(await send(d, 'coredoex', created)).toEqual({ value: false })
  expect(await send(d, 'coregetd', created)).toMatchObject({ code: -1728 })
  await send(d, 'CrSelect', original)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url + 'elsewhere')
})

test('Apple Events read and select the local pane of a shared split Favorite in each Space', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.page.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const tiles = d.page.locator('.favorite.split .favorite-panes button')
  await expect(tiles).toHaveCount(2)
  const personal = spec('tAbB', 1, space('Personal'))
  const work = spec('tAbB', 1, space('Work'))
  await applicationAction(d, 'space:2')
  await expect(d.page.locator('.space-name').first()).toHaveText('Work')
  await tiles.first().click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => get(d, prop('URL ', tab))).toBe(d.url)
  expect(await get(d, prop('URL ', personal))).toBe(d.url + 'next')
  expect(await get(d, prop('pnam', personal))).toBe('Italian Gardens')
  expect(await get(d, prop('URL ', work))).toBe(d.url)
  const localTabs = async () =>
    ((await get(d, prop('URL ', all))) as string[]).filter((url) => url.startsWith(d.url))
  expect(await localTabs()).toEqual([d.url])
  expect(await send(d, 'CrSelect', personal)).not.toHaveProperty('error')
  await d.ready('Italian Gardens')
  await expect.poll(localTabs).toEqual([d.url + 'next'])
  expect(await get(d, prop('pnam', work))).toBe('Hotel de Russie')
  expect(await send(d, 'CrSelect', work)).not.toHaveProperty('error')
  await d.ready('Hotel de Russie')
  expect(await get(d, prop('URL ', personal))).toBe(d.url + 'next')
  await d.guest("document.querySelector('input').value = 'Keep Work'")
  expect(
    await send(d, 'coresetd', prop('URL ', personal), { data: d.url + 'elsewhere' }),
  ).not.toHaveProperty('error')
  await expect.poll(() => get(d, prop('URL ', personal))).toBe(d.url + 'elsewhere')
  expect(await get(d, prop('URL ', work))).toBe(d.url)
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep Work')
  expect(await send(d, 'CrSelect', personal)).not.toHaveProperty('error')
  await d.ready('Around Rome')
})

const insertion = (kpos: string, kobj: Spec) => ({ $: 'insl', kpos, kobj })
function make(d: Desktop, insh: Spec, suffix: string, location?: string) {
  return send(d, 'corecrel', null, {
    kocl: 'tAbB',
    insh,
    prdt: { $: 'reco', 'URL ': d.url + suffix, loca: location },
  })
}

test('scripts place new tabs around a stable anchor and move the live tab through each sidebar location', async ({
  desktop: d,
}) => {
  await d.skip()
  const work = space('Work')
  const rows = spec('tAbB', 'all ', work)
  const create = async (position: string, anchor: Spec, suffix: string, location?: string) => {
    const reply = await make(d, insertion(position, anchor), suffix, location)
    expect(reply.error).toBeUndefined()
    return asSpec(reply.value)
  }
  const original = await create('end ', rows, '')
  await d.ready('Hotel de Russie')
  await d.guest('window.testAppleTab = 24')
  await create('afte', original, 'next')
  await create('befo', original, 'elsewhere')
  await create('bgng', work, 'first')
  await create('end ', rows, 'last')
  const urls = prop('URL ', rows)
  const order = ['first', 'elsewhere', '', 'next', 'last'].map((p) => d.url + p)
  expect(await get(d, urls)).toEqual(order)
  expect(await get(d, prop('URL ', spec('tAbB', 'prev', original, 'rele')))).toBe(d.url + 'elsewhere')
  expect(await get(d, prop('URL ', spec('tAbB', 'next', original, 'rele')))).toBe(d.url + 'next')
  await send(d, 'CrSelect', original)
  await d.ready('Hotel de Russie')
  const move = async (data: string) => {
    expect(await send(d, 'coresetd', prop('loca', original), { data })).not.toHaveProperty('error')
    expect(await get(d, prop('loca', original))).toBe(data)
    expect(await get(d, prop('ID  ', tab))).toBe(original.seld)
    expect(await d.guest('window.testAppleTab')).toBe(24)
  }
  await move('pinned')
  await move('topApp')
  await move('topApp')
  expect(await get(d, prop('URL ', spec('tAbB', 'all ', space('Personal'))))).toContain(d.url)
  expect((await d.snapshot()).profiles[0].favorites).toEqual([original.seld])
  await move('unpinned')
  await create('end ', rows, 'pinned', 'pinned')
  expect(await get(d, prop('loca', rows))).toEqual(['pinned', ...order.map(() => 'unpinned')])
  const prior = await get(d, urls)
  expect(await send(d, 'coresetd', prop('loca', original), { data: 'archived' })).toMatchObject({
    code: -1700,
  })
  expect(await make(d, insertion('befo', original), 'bad', 'pinned')).toHaveProperty('error')
  expect(await make(d, insertion('afte', spec('tAbB', 99, work)), 'bad')).toMatchObject({ code: -1728 })
  expect(await make(d, insertion('rplc', original), 'bad')).toHaveProperty('error')
  expect(await get(d, urls)).toEqual(prior)
})

test('insertion honors closed folder boundaries, Today groups and a full Favorites grid', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  const personal = data.spaces[0]
  const spaceId = personal.id
  data.onboarded = true
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Films')!
  const pin = openTab(data, d.url + 'next', { spaceId, folderId, zone: 'pinned' }, 'Fountain', false)
  Object.assign(data.items[folderId], { open: false })
  for (let i = 0; i < MAX_FAVORITES; i++) {
    openTab(
      data,
      d.url + 'favorite/' + i,
      { spaceId, zone: 'favorites' },
      'Saved ' + i,
      false,
    ).sleeping = true
  }
  const today = openTab(data, d.url, { spaceId, zone: 'today' })
  today.todayGroup = { id: 'trip', title: 'Rome' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const byID = (id: string) => spec('tAbB', id, front, 'ID  ')
  const count = Object.keys(data.items).length
  expect(await make(d, front, 'over', 'topApp')).toHaveProperty('error')
  expect(await send(d, 'coresetd', prop('loca', tab), { data: 'topApp' })).toHaveProperty('error')
  expect(Object.keys((await d.snapshot()).items)).toHaveLength(count)
  const reply = await make(d, insertion('afte', byID(pin.id)), 'elsewhere')
  expect(reply.error).toBeUndefined()
  await expect(d.page.locator('[data-item="' + folderId + '"]')).toHaveAttribute('aria-expanded', 'true')
  await expect(d.page.locator('[data-item="' + pin.id + '"]')).toBeVisible()
  expect((await d.snapshot()).items[folderId]).toMatchObject({
    open: false,
    children: [pin.id, asSpec(reply.value).seld],
  })
  const grouped = await make(d, insertion('befo', byID(today.id)), 'next')
  expect(grouped.error).toBeUndefined()
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual([asSpec(grouped.value).seld, today.id])
  expect(after.items[after.spaces[0].today[0]]).toMatchObject({ todayGroup: today.todayGroup })
})

test('scripts reject unsafe destinations and unapproved page code, hide Incognito contents and distinguish Little Arc', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const home = asSpec(await get(d, front))
  for (const url of [
    'file:///etc/example',
    'javascript:void(0)',
    'https://user:pass@example.com/',
    'arc://history',
  ]) {
    expect(await send(d, 'coresetd', prop('URL ', tab), { data: url })).toMatchObject({ code: -1700 })
    expect(await send(d, 'corecrel', front, { kocl: 'tAbB', prdt: { 'URL ': url } })).toMatchObject({
      code: -1700,
    })
  }
  expect(await send(d, 'CrSuExJa', tab, { JvSc: 'document.title="changed"' })).toMatchObject({
    code: -1743,
  })
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
  const next = d.app.waitForEvent('window')
  const made = await send(d, 'corecrel', null, { kocl: 'WiND', prdt: { inco: true } })
  const incognito = await next
  const privateWindow = asSpec(made.value)
  const field = incognito.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill(d.url + 'next')
  await field.press('Enter')
  await expect(incognito.locator('.side-row.current')).toContainText('Italian Gardens')
  await expect.poll(() => get(d, prop('mode'))).toBe('incognito')
  expect(await get(d, prop('inco', privateWindow))).toBe(true)
  expect(await get(d, prop('pnam', privateWindow))).toBe('Incognito')
  expect(await get(d, prop('acTa', privateWindow))).toBeNull()
  const windows = spec('WiND', 'all ')
  const urls = prop('URL ', spec('tAbB', 'all ', windows))
  expect(await get(d, urls)).toEqual([[], await get(d, prop('URL ', spec('tAbB', 'all ', home)))])
  expect(await get(d, prop('URL ', prop('acTa', windows)))).toEqual([null, d.url])
  await expect(get(d, prop('URL ', prop('acTa', privateWindow)))).rejects.toThrow(
    'No matching browser object',
  )
  expect(await get(d, all)).toEqual([])
  expect(await send(d, 'corecnte', null, { kocl: 'WiND' })).toEqual({ value: 2 })
  expect(await send(d, 'coresetd', prop('mode', privateWindow), { data: 'normal' })).toMatchObject({
    code: -1708,
  })
  await send(d, 'coreclos', privateWindow)
  await expect.poll(() => incognito.isClosed()).toBe(true)
  const newLittle = d.app.waitForEvent('window')
  const created = await send(d, 'corecrel', null, {
    kocl: 'tAbB',
    prdt: { 'URL ': d.url + 'elsewhere' },
  })
  const little = await newLittle
  const littleTab = asSpec(created.value)
  await expect.poll(() => get(d, prop('pnam', littleTab))).toBe('Around Rome')
  expect(await get(d, prop('URL ', littleTab))).toBe(d.url + 'elsewhere')
  expect(await send(d, 'coresetd', prop('loca', littleTab), { data: 'pinned' })).toMatchObject({
    code: -1708,
  })
  await send(d, 'coreclos', littleTab)
  await expect.poll(() => little.isClosed()).toBe(true)
  expect(await get(d, prop('URL ', prop('acTa', home)))).toBe(d.url)
})

test('window indices reject invalid positions without moving a window', async ({ desktop: d }) => {
  await d.skip()
  const original = asSpec(await get(d, front))
  for (const data of [0, -1, 2]) {
    expect(await send(d, 'coresetd', prop('pidx', original), { data })).toMatchObject({ code: -1719 })
  }
  for (const data of ['1', 1.5, true]) {
    expect(await send(d, 'coresetd', prop('pidx', original), { data })).toMatchObject({ code: -1700 })
  }
  expect(await get(d, prop('pidx', original))).toBe(1)
})

if (process.platform === 'darwin') {
  test('a native Apple Event moves the front window behind two others and preserves each ID', async ({
    desktop: d,
  }) => {
    await d.skip()
    const allWindows = spec('WiND', 'all ')
    const order = () => get(d, allWindows)
    const create = async () => {
      const shown = d.app.waitForEvent('window')
      const result = await send(d, 'corecrel', null, { kocl: 'WiND' })
      await shown
      expect(result.error).toBeUndefined()
      await expect.poll(() => get(d, front)).toEqual(result.value)
      return result.value
    }
    const a = await get(d, front)
    const b = await create()
    const c = await create()
    expect(await order()).toEqual([c, b, a])
    const fixture = buildFixture(d)
    const index = await d.app.evaluate((_electron, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return req(path).setFrontIndex(3)
    }, fixture)
    expect(index).toBe('3')
    expect(await order()).toEqual([b, a, c])
    const place = async (window: unknown, data: number) => {
      const result = await send(d, 'coresetd', prop('pidx', asSpec(window)), { data })
      expect(result.error).toBeUndefined()
      await expect.poll(() => get(d, prop('pidx', asSpec(window)))).toBe(data)
    }
    await place(c, 2)
    expect(await order()).toEqual([b, c, a])
    await place(c, 3)
    expect(await order()).toEqual([b, a, c])
    await place(a, 1)
    expect(await order()).toEqual([a, b, c])
    await place(b, 2)
    expect(await order()).toEqual([a, b, c])
  })

  test('a native Apple Event reads this Mac window and round-trips a tab reference', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const fixture = buildFixture(d)
    const result = await d.app.evaluate(async (_electron, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return req(path).readPage()
    }, fixture)
    expect(result).toBe('Personal / Hotel de Russie')
    const placed = await d.app.evaluate(async (_electron, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return req(path).readPage(true)
    }, fixture)
    expect(placed).toBe('Hotel de Russie / pinned')
    expect(await get(d, prop('loca', tab))).toBe('pinned')
  })

  test('JavaScript permission requires an affirmative menu choice and ends at quit', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const javascript = () => send(d, 'CrSuExJa', tab, { JvSc: 'document.title' })
    const switchPermission = async (response: number) => {
      await d.app.evaluate(({ dialog }, answer) => {
        const old = dialog.showMessageBoxSync
        dialog.showMessageBoxSync = () => {
          dialog.showMessageBoxSync = old
          return answer
        }
      }, response)
      await applicationAction(d, 'allowAppleEvents')
    }
    await switchPermission(0)
    expect(await javascript()).toMatchObject({ code: -1743 })
    await switchPermission(1)
    expect(await javascript()).toEqual({ value: 'Hotel de Russie' })
    await applicationAction(d, 'allowAppleEvents')
    expect(await javascript()).toMatchObject({ code: -1743 })
    await switchPermission(1)
    expect(await javascript()).toEqual({ value: 'Hotel de Russie' })
    await d.restart()
    await d.ready('Hotel de Russie')
    expect(await javascript()).toMatchObject({ code: -1743 })
  })
}
