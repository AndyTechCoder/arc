import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, openTab, tabById } from '../../src/shared/workspace'
import { test, expect, mod, type Desktop } from './browser'

async function action(d: Desktop, title: string) {
  await d.page.keyboard.press(mod + '+t')
  const field = d.page.locator('.command input')
  await field.fill('/ ' + title)
  await expect(d.page.locator('.result.selected strong').first()).toHaveText(title)
  await field.press('Enter')
}

test('mute commands reach split and background guests in the requesting Profile and respect site sound', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  const studio = newProfile('Studio')
  data.onboarded = true
  data.settings.animations = false
  data.profiles[0].sites['https://quiet.test'] = { muted: true }
  data.profiles.push(studio)
  data.spaces[1].profileId = studio.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.app.evaluate(({ session }, profiles) => {
    for (const { id, name } of profiles) {
      session
        .fromPartition('persist:arc-' + id)
        .protocol.handle(
          'https',
          (req) =>
            new Response(
              '<title>' + name + ' ' + new URL(req.url).hostname + '</title><body>Track</body>',
              { headers: { 'Content-Type': 'text/html' } },
            ),
        )
    }
  }, data.profiles)
  const p = d.page
  async function muted() {
    return d.app.evaluate(({ webContents }) =>
      Object.fromEntries(
        webContents
          .getAllWebContents()
          .filter((w) => /^https:\/\/(quiet|tune|news)\.test\//.test(w.getURL()))
          .map((w) => [w.getTitle(), w.isAudioMuted()]),
      ),
    )
  }
  await p.getByLabel('Switch to Work').click()
  await d.open('https://tune.test')
  await d.ready('Studio tune.test')
  await p.getByLabel('Switch to Personal').click()
  await d.open('https://quiet.test')
  await d.ready('Default quiet.test')
  await d.open('https://tune.test')
  await d.ready('Default tune.test')
  await p.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter('https://news.test')
  await d.ready('Default news.test')
  const before = {
    'Default tune.test': false,
    'Default news.test': false,
    'Studio tune.test': false,
    'Default quiet.test': true,
  }
  await expect.poll(muted).toEqual(before)
  await action(d, 'Mute All Tabs')
  await expect.poll(muted).toEqual({ ...before, 'Default tune.test': true, 'Default news.test': true })
  await action(d, 'Unmute All Tabs')
  await expect.poll(muted).toEqual(before)
})

test('resetting a Space returns every sleeping nested pin in a single change without opening it', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  const folder = space.pinned.find((id) => data.items[id].kind === 'folder')!
  const pins = []
  for (let i = 0; i < 350; i++) {
    const pin = openTab(
      data,
      d.url + 'saved/' + i,
      { spaceId: space.id, zone: 'pinned', folderId: folder },
      'Saved ' + i,
      false,
    )
    pin.pages[0].url = d.url + 'next'
    pin.pages[0].title = 'Away'
    pin.sleeping = true
    pins.push(pin.id)
  }
  const other = openTab(data, d.url, { spaceId: data.spaces[1].id, zone: 'pinned' }, 'Other', false)
  other.pages[0].url = d.url + 'next'
  other.sleeping = true
  const exploring = openTab(data, d.url + 'next', { spaceId: space.id, zone: 'today' }, 'Today', false)
  const active = openTab(data, d.url, { spaceId: space.id, zone: 'favorites' }, 'Saved')
  active.pages[0].url = d.url + 'next'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Italian Gardens')
  const before = await d.page.evaluate(async () => {
    const counts: number[] = []
    window.arc.on('patch', ({ patches }) => {
      const size = patches.filter((row) => row.path.at(-1) === 'url').length
      if (size) counts.push(size)
    })
    Reflect.set(window, 'navigationCounts', counts)
    return (await window.arc.request('bootstrap', undefined)).revision
  })
  await d.page.evaluate(() => window.arc.request('command', { id: 'resetSpace' }))
  await d.ready('Hotel de Russie')
  const after = await d.snapshot()
  expect(tabById(after, active.id)?.pages[0].url).toBe(d.url)
  expect(tabById(after, other.id)?.pages[0].url).toBe(d.url + 'next')
  expect(tabById(after, exploring.id)?.pages[0].url).toBe(d.url + 'next')
  expect(
    pins.every((id, i) => {
      const pin = tabById(after, id)
      return (
        pin?.sleeping && pin.pages[0].url === d.url + 'saved/' + i && pin.pages[0].title === 'Saved ' + i
      )
    }),
  ).toBe(true)
  expect(await d.page.evaluate(() => Reflect.get(window, 'navigationCounts'))).toEqual([350])
  expect(
    await d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).revision),
  ).toBeGreaterThan(before)
  expect(
    await d.app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().some((c) => c.getURL().includes('/saved/')),
    ),
  ).toBe(false)
})

test('Mute All Tabs spans Blank Windows in this Profile and never crosses the private boundary', async ({
  desktop: d,
}) => {
  const guestId = () =>
    d.page
      .locator('.page-frame.active webview')
      .first()
      .evaluate((element) => (element as Electron.WebviewTag).getWebContentsId())
  await d.skip()
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const normal = await guestId()
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('command', { id: 'blank' }))
  d.page = await next
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const blank = await guestId()
  const secret = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await secret
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  const incognito = await guestId()
  const check = () =>
    d.app.evaluate(
      ({ webContents }, ids) => ids.map((id) => webContents.fromId(id)?.isAudioMuted()),
      [normal, blank, incognito],
    )
  await expect.poll(check).toEqual([false, false, false])
  await main.evaluate(() => window.arc.request('command', { id: 'muteAll' }))
  await expect.poll(check).toEqual([true, true, false])
  await action(d, 'Mute All Tabs')
  await expect.poll(check).toEqual([true, true, true])
  await main.evaluate(() => window.arc.request('command', { id: 'unmuteAll' }))
  await expect.poll(check).toEqual([false, false, true])
})
