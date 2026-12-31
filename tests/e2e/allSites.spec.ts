import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile } from '../../src/shared/workspace'
import { test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

test('All sites measures known origins without navigating or exposing history-only sites, cookie values or paths', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const origin = new URL(d.url).origin
  await d.open(d.url + 'postcard?private=travel#hidden')
  await d.ready('A postcard from Rome')
  await d.guest(`(async()=>{
    document.cookie="synthetic=placeholder"
    const cache=await caches.open('trip')
    await cache.put('/entry',new Response(new Uint8Array(64*1024)))
    return true
  })()`)
  await applicationAction(d, 'close')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(0)
  await d.page.evaluate(async (profileId) => {
    // A site that still has data may be older than several hundred
    // navigations, even after its final cookie is cleared.
    for (let i = 0; i < 288; i++)
      await window.arc.request('visit', {
        profileId,
        page: { url: 'https://history-only-' + i + '.test/private?query=' + i, title: 'A private page' },
        count: true,
      })
  }, profileId)
  const targets = () =>
    d.app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .map((w) => w.id)
        .sort(),
    )
  const before = await targets()
  const visits = await d.app.evaluateHandle(({ app }) => {
    const urls: string[] = []
    app.on('web-contents-created', (_, wc) => {
      wc.on('did-start-navigation', ({ url }) => {
        if (/^https?:/.test(url)) urls.push(url)
      })
    })
    return urls
  })
  const inventory = () =>
    d.page.evaluate((profileId) => window.arc.request('siteInventory', profileId), profileId)
  const entries = await inventory()
  expect(entries.partial).toBe(false)
  expect(entries.sites.map((s) => s.origin)).toEqual([origin])
  expect(entries.sites[0].bytes).toBeGreaterThan(64000)
  expect(entries.cookies).toEqual([{ domain: '127.0.0.1', count: 1 }])
  expect(JSON.stringify(entries)).not.toMatch(
    /history-only|private|hidden|synthetic|placeholder|entry|travel/,
  )
  await expect.poll(targets).toEqual(before)
  await d.page.evaluate(
    ({ profileId, origin }) =>
      window.arc.request('clear', { profileId, origin, kinds: ['cookiesOnly'] }),
    { profileId, origin },
  )
  const quota = await inventory()
  expect(quota.partial).toBe(false)
  expect(quota.cookies).toEqual([])
  expect(quota.sites.map((s) => s.origin)).toEqual([origin])
  expect(quota.sites[0].bytes).toBeGreaterThan(64000)
  await expect.poll(targets).toEqual(before)
  expect(await visits.jsonValue()).toEqual([])
  await visits.dispose()
})

const rooms = 'https://rooms.example.org'
const booking = 'http://rooms.example.org:8080'
const mail = 'https://mail.example.org'

async function multipleOrigins(d: Desktop) {
  const data = createWorkspace()
  data.onboarded = true
  const profile = data.profiles[0]
  const studio = newProfile('Studio')
  data.profiles.push(studio)
  data.spaces[1].profileId = studio.id
  profile.sites[rooms] = { permissions: { 'media:video': 'deny' }, zoom: 1.25 }
  profile.sites[booking] = { permissions: { images: 'deny' } }
  profile.sites[mail] = { permissions: { notifications: 'deny' } }
  studio.sites[rooms] = { permissions: { images: 'deny' } }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.app.evaluate(
    async ({ session }, { ids, rooms, mail }) => {
      for (const id of ids) {
        const partition = session.fromPartition('persist:arc-' + id)
        for (const url of [rooms, mail, 'https://travel.test']) {
          await partition.cookies.set({ url, name: 'trip', value: 'placeholder' })
        }
      }
    },
    { ids: [profile.id, studio.id], rooms, mail },
  )
  await d.open('arc://settings/content/all')
  const web = d.page.locator('.web-settings:visible')
  await expect(web.getByRole('status')).toContainText('Measured storage')
  const counts = async (id = profile.id) =>
    (await d.page.evaluate((id) => window.arc.request('siteCounts', id), id)).map((c) => c.domain).sort()
  return {
    web,
    profile,
    studio,
    counts,
    filter: web.getByRole('searchbox', { name: 'Filter sites on page' }),
  }
}

test('All sites lays out grouped domains, opens the exact origin and returns to the same selection', async ({
  desktop: d,
}, info) => {
  const { web, filter, counts } = await multipleOrigins(d)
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
    const sort = web.getByRole('combobox', { name: 'Sort by' })
    await expect(sort).toHaveValue('visits')
    await sort.selectOption('name')
    const group = web.getByRole('button', { name: 'example.org', exact: true })
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await group.click()
    await expect(group).toHaveAttribute('aria-expanded', 'true')
    await expect(web.locator('.ws-stored-row[data-nested]')).toHaveCount(4)
    await web.evaluate(async (el) => {
      await el.ownerDocument.fonts.ready
    })
    await web.screenshot({ path: info.outputPath('all-sites.png'), animations: 'disabled' })
    const layout = await web.evaluate((el) => {
      const local = el.getBoundingClientRect()
      const card = el.querySelector('.ws-subpage')!.getBoundingClientRect()
      const pos = (selector: string) => {
        const r = el.querySelector(selector)!.getBoundingClientRect()
        return [r.left - card.left, r.top - local.top, r.width, r.height].map(Math.round)
      }
      return {
        sort: pos('.ws-site-sort'),
        select: pos('.ws-site-sort select'),
        clear: pos('.ws-stored-total button'),
        first: pos('.ws-stored-row'),
        icon: pos('.ws-stored-site .ws-default-favicon'),
        title: pos('.ws-stored-text'),
        toggle: pos('.ws-stored-site > svg'),
        remove: pos('.ws-remove-site'),
        child: pos('.ws-stored-row[data-nested] .ws-stored-text'),
      }
    })
    expect(layout.sort.slice(0, 2)).toEqual([36, 128])
    expect(layout.select.slice(1)).toEqual([128, 200, 36])
    expect(layout.clear[1]).toBe(186)
    expect(layout.clear[3]).toBe(36)
    expect(layout.first).toEqual([40, 236, 600, 57])
    expect(layout.icon).toEqual([40, 257, 16, 16])
    expect(layout.title[0]).toBe(72)
    expect(layout.toggle).toEqual([551, 249, 32, 32])
    expect(layout.remove).toEqual([608, 249, 32, 32])
    expect(layout.child[0]).toBe(132)
    await filter.fill('example.org')
    const room = web.getByRole('button', { name: rooms, exact: true })
    await room.click()
    await expect(web.getByLabel('Camera', { exact: true })).toHaveValue('deny')
    await web.getByRole('button', { name: 'Back to All sites' }).click()
    await expect(filter).toHaveValue('example.org')
    await expect(sort).toHaveValue('name')
    await expect(group).toHaveAttribute('aria-expanded', 'true')
    await expect(room).toBeFocused()
    await filter.clear()
    await web.getByRole('button', { name: 'Delete data for example.org', exact: true }).click()
    const dialog = web.getByRole('dialog', { name: 'Delete site data and permissions' })
    await expect(dialog).toContainText('4 entries')
    await web.screenshot({ path: info.outputPath('all-sites-confirm.png'), animations: 'disabled' })
    await p.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await counts()).toHaveLength(3)
    await resize(360)
    await expect(group).toBeVisible()
    await expect
      .poll(() =>
        web.evaluate(
          (el) => el.querySelector('main')!.scrollWidth - el.querySelector('main')!.clientWidth,
        ),
      )
      .toBe(0)
    await web.screenshot({ path: info.outputPath('all-sites-narrow.png'), animations: 'disabled' })
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('All sites never broadens filtered deletion to shared cookies, other origins or another Profile', async ({
  desktop: d,
}) => {
  const { web, filter, profile, studio, counts } = await multipleOrigins(d)
  const original = ['mail.example.org', 'rooms.example.org', 'travel.test']
  const grants = async () => (await d.snapshot()).profiles.find((p) => p.id === profile.id)!.sites
  const confirm = async (name: string) => {
    const dialog = web.getByRole('dialog', { name, exact: true })
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  expect(await counts()).toEqual(original)
  await filter.fill(':8080')
  await expect(web.getByRole('button', { name: booking, exact: true })).toBeVisible()
  await web.getByRole('button', { name: 'Delete displayed data' }).click()
  await confirm('Delete displayed data')
  expect(await counts()).toEqual(original)
  expect((await grants())[booking]?.permissions).toEqual({ images: 'deny' })
  await filter.fill('rooms.example.org')
  await web.getByRole('button', { name: 'Delete displayed data' }).click()
  await confirm('Delete displayed data')
  const remaining = ['mail.example.org', 'travel.test']
  expect(await counts()).toEqual(remaining)
  expect((await grants())[booking]?.permissions).toEqual({ images: 'deny' })
  expect((await grants())[rooms]?.permissions).toEqual({ 'media:video': 'deny' })
  await web.getByRole('button', { name: 'example.org', exact: true }).click()
  const remove = web.getByRole('button', { name: 'Delete data for ' + rooms, exact: true })
  await remove.click()
  await expect(web.getByRole('dialog')).toHaveCSS('height', '180px')
  await web.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  expect((await grants())[rooms]?.permissions).toEqual({ 'media:video': 'deny' })
  await remove.click()
  await confirm('Delete site data and permissions')
  await expect.poll(async () => (await grants())[rooms]).toEqual({ zoom: 1.25 })
  await expect(web.getByRole('button', { name: rooms, exact: true })).toHaveCount(0)
  expect((await grants())[booking]?.permissions).toEqual({ images: 'deny' })
  expect((await grants())[mail]?.permissions).toEqual({ notifications: 'deny' })
  expect(await counts()).toEqual(remaining)
  await filter.clear()
  const removeAll = web.getByRole('button', { name: 'Delete all data' })
  await removeAll.click()
  await expect(web.getByRole('dialog')).toHaveCSS('height', '204px')
  await d.page.keyboard.press('Escape')
  expect(await counts()).toEqual(remaining)
  await removeAll.click()
  await confirm('Delete all data')
  expect(await counts()).toEqual([])
  expect((await grants())[mail]?.permissions).toEqual({ notifications: 'deny' })
  expect(await counts(studio.id)).toEqual(original)
  expect(
    (await d.snapshot()).profiles.find((p) => p.id === studio.id)?.sites[rooms]?.permissions,
  ).toEqual({ images: 'deny' })
})

test('All sites brings a scrolled origin back into focus and clears only a cookie scope when requested', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const profile = data.profiles[0]
  for (let i = 100; i < 160; i++)
    profile.sites['https://stay-' + i + '.test'] = { permissions: { notifications: 'deny' } }
  profile.sites[rooms] = { permissions: { images: 'deny' } }
  profile.sites[booking] = { permissions: { images: 'deny' } }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.app.evaluate(
    async ({ session }, { id, rooms }) => {
      const jar = session.fromPartition('persist:arc-' + id).cookies
      await jar.set({ url: rooms, name: 'trip', value: 'test' })
      await jar.set({ url: 'https://stay-104.test', name: 'other', value: 'test' })
    },
    { id: profile.id, rooms },
  )
  await d.open('arc://settings/content/all')
  const web = d.page.locator('.web-settings:visible')
  const sort = web.getByRole('combobox', { name: 'Sort by' })
  await sort.selectOption('name')
  const target = web.getByRole('button', { name: 'https://stay-141.test', exact: true })
  const scrollTop = () => web.locator('main').evaluate((el) => el.scrollTop)
  await target.evaluate((btn) => btn.scrollIntoView({ block: 'center' }))
  await expect(target).toBeInViewport()
  const position = await scrollTop()
  expect(position).toBeGreaterThan(1000)
  await target.click()
  await web.getByRole('button', { name: 'Back to All sites' }).click()
  await expect(target).toBeFocused()
  await expect(target).toBeInViewport()
  await expect.poll(scrollTop).toBe(position)
  await sort.selectOption('storage')
  const group = web.locator('.ws-stored-group').first()
  await expect(group).toContainText('example.org')
  await group.getByRole('button', { name: 'example.org', exact: true }).click()
  await group.getByRole('button', { name: 'Delete data for rooms.example.org', exact: true }).click()
  const modal = web.getByRole('dialog', { name: 'Delete cookies', exact: true })
  await expect(modal).not.toContainText('drafts')
  await modal.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect(group).toContainText('stay-104.test')
  const origins = (await d.snapshot()).profiles[0].sites
  for (const name of [rooms, booking]) expect(origins[name]?.permissions).toEqual({ images: 'deny' })
  const cookies = await d.page.evaluate((id) => window.arc.request('siteCounts', id), profile.id)
  expect(cookies).toEqual([{ domain: 'stay-104.test', count: 1 }])
})

test('site data retries a failed quota read once and leaves an unavailable measurement unknown', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const origin = new URL(d.url).origin
  const before = await d.app.evaluate(({ webContents }) => webContents.getAllWebContents().length)
  const usage = () =>
    d.page.evaluate(({ profileId, origin }) => window.arc.request('siteUsage', { profileId, origin }), {
      profileId,
      origin,
    })
  const attempts = await d.app.evaluateHandle(({ app }, origin) => {
    const seen: number[] = []
    app.on('web-contents-created', (_, wc) => {
      const client = wc.debugger
      const send = client.sendCommand.bind(client)
      client.sendCommand = (method, params, ...rest) => {
        if (method === 'Storage.getUsageAndQuota' && params?.origin === origin) {
          seen.push(wc.id)
          if (seen.length === 2) return Promise.resolve({ usage: 0 })
          // A disconnected target cannot answer even an immediate retry.
          if (seen.length === 1) client.detach()
          return Promise.reject(new Error('Quota temporarily unavailable'))
        }
        return send(method, params, ...rest)
      }
    })
    return seen
  }, origin)
  const first = await usage()
  expect(new Set(await attempts.jsonValue()).size).toBe(2)
  expect(first.bytes).toBe(0)
  expect((await usage()).bytes).toBeUndefined()
  const targets = await attempts.jsonValue()
  expect(targets).toHaveLength(4)
  expect(new Set(targets).size).toBe(4)
  await attempts.dispose()
  await expect
    .poll(() => d.app.evaluate(({ webContents }) => webContents.getAllWebContents().length))
    .toBe(before)
})
