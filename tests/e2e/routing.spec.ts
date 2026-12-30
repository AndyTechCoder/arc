import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createWorkspace, newProfile, uid } from '../../src/shared/workspace'
import { test, expect, mod, primary, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'

async function routes(d: Desktop, separate = false, match = d.url + 'NEXT/') {
  const data = createWorkspace()
  data.onboarded = true
  const [, work] = data.spaces
  if (separate) {
    const other = newProfile('Studio')
    data.profiles.push(other)
    work.profileId = other.id
  }
  data.settings.littleArc = false
  data.settings.defaultSpace = work.id
  data.settings.routes = [
    { id: uid(), match: 'contains', pattern: '#here', target: 'current' },
    { id: uid(), match: 'contains', pattern: '#little', target: 'little' },
    { id: uid(), match: 'equals', pattern: match, target: work.id },
  ]
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
}

async function today(d: Desktop) {
  const { spaces, items } = await d.snapshot()
  return spaces.map((space) =>
    space.today.map((id) => {
      const tab = items[id]
      return tab.kind === 'tab' ? tab.pages.map((p) => p.url.slice(d.url.length)).join(',') : ''
    }),
  )
}

const menuTitle = (d: Desktop) =>
  d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('moveHere')?.label)

test('a typed new-tab address follows the first named Space rule and ignores the external default', async ({
  desktop: d,
}) => {
  await routes(d)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await p.keyboard.press(mod + '+t')
  await d.enter(d.url + 'next#here')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await expect.poll(async () => (await today(d))[0][0]).toBe('next#here')
  await d.ready('Italian Gardens')
  await p.keyboard.press(mod + '+t')
  const arriving = d.app.waitForEvent('window')
  await d.enter(d.url + 'next#little')
  d.page = await arriving
  await expect(d.page.locator('.little-toolbar')).toBeVisible()
  expect(
    await d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).options),
  ).toMatchObject({ mode: 'little', url: d.url + 'next#little' })
  await d.ready('Italian Gardens')
  expect(await d.guest('location.hash')).toBe('#little')
  const little = d.page
  await d.guestKey('W', [primary])
  await expect.poll(() => little.isClosed()).toBe(true)
  d.page = p
  await focusNativeWindow(d, p)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await p.keyboard.press(mod + '+t')
  await d.enter(d.url.slice(7) + 'next')
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect.poll(() => today(d)).toEqual([['next#here', ''], ['next']])
})

test('location edits and background addresses do not move a document to another Space', async ({
  desktop: d,
}) => {
  await routes(d)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guestKey('T', [primary])
  const box = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await box.fill(d.url + 'next?later')
  await box.press(mod + '+Enter')
  await expect.poll(() => today(d)).toEqual([['next?later', ''], []])
  await p.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await d.guestKey('L', [primary])
  const location = p.locator('.command').getByRole('combobox', { name: 'Developer URL' })
  await location.fill(d.url + 'next')
  await location.press('Enter')
  await d.ready('Italian Gardens')
  await expect.poll(() => today(d)).toEqual([['next?later', 'next'], []])
  await expect(p.locator('.space-name')).toHaveText('Personal')
})

test('expanding a routed Peek in the same Profile moves the live document, while a split stays with its owner', async ({
  desktop: d,
}, info) => {
  await routes(d)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  await expect.poll(() => menuTitle(d)).toBe('Open in Work')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const document = p.locator('.page-frame.active [data-page-id]')
  const pageID = await document.getAttribute('data-page-id')
  expect(pageID).toBeTruthy()
  await d.guest('document.querySelector("input").value="Keep this draft"')
  await d.guestKey('O', [primary])
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect(document).toHaveAttribute('data-page-id', pageID!)
  await expect.poll(() => today(d)).toEqual([[''], ['next']])
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep this draft')
  await d.snap(info.outputPath('routed-peek.png'))
  await d.guestKey('Left', [primary, 'alt'])
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await p.locator('.peek-tools').getByLabel('Open in Split View').click()
  await expect.poll(() => today(d)).toEqual([[',next'], ['next']])
  await expect(p.locator('.space-name')).toHaveText('Personal')
})

test('a Peek crossing Profiles honors an unload veto and opens only the address after approval', async ({
  desktop: d,
}) => {
  await routes(d, true)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('localStorage.setItem("test-profile","personal")')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const expand = p.getByLabel('Expand Peek', { exact: true })
  await expect.poll(() => menuTitle(d)).toBe('Open in Work')
  await d.app.evaluate(({ dialog }) => {
    let decisions = [0, 1]
    dialog.showMessageBoxSync = () => decisions.shift() ?? 1
  })
  await d.guestClick('input')
  await d.guest(`window.questions=0
  document.activeElement.value="In progress"
  window.onbeforeunload=()=>{window.questions++;return 'stay'}
  true`)
  const prompt = p.getByRole('dialog', { name: 'Move tab to Work?' })
  const skip = prompt.getByRole('checkbox')
  await expand.click()
  await skip.check()
  await prompt.getByRole('button', { name: 'Move it' }).click()
  await expect.poll(() => d.guest('window.questions')).toBe(1)
  await expect(expand).toBeVisible()
  expect(await d.guest('document.querySelector("input").value')).toBe('In progress')
  await expand.click()
  await expect(skip).not.toBeChecked()
  await prompt.getByRole('button', { name: 'Move it' }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.ready('Italian Gardens')
  await expect.poll(() => today(d)).toEqual([[''], ['next']])
  expect(await d.guest('localStorage.getItem("test-profile")')).toBeNull()
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
})

const routedAddress = 'https://gardens.test/next'

async function routeFixture(d: Desktop) {
  await routes(d, true, routedAddress)
  const { spaces } = await d.snapshot()
  await d.app.evaluate(
    ({ session }, profiles) => {
      for (const id of profiles) {
        const ses = session.fromPartition('persist:arc-' + id)
        ses.protocol.handle(
          'https',
          () =>
            new Response('<!doctype html><title>Italian Gardens</title><h1>Gardens</h1>', {
              headers: { 'Content-Type': 'text/html' },
            }),
        )
      }
    },
    spaces.map((space) => space.profileId),
  )
}

async function learnedVisits(d: Desktop) {
  const { spaces } = await d.snapshot()
  return d.page.evaluate(
    async ({ profiles, url }) =>
      Promise.all(
        profiles.map(async (profileId) => {
          const rows = await window.arc.request('history', { profileId, query: 'next', ranked: true })
          return rows.filter((row) => row.url === url).map((row) => row.typedCount)
        }),
      ),
    { profiles: spaces.map((space) => space.profileId), url: routedAddress },
  )
}

test('a routed typed address is learned only in the Profile where it opened', async ({ desktop: d }) => {
  await routeFixture(d)
  const p = d.page
  const destination = routedAddress
  await d.open(destination)
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect.poll(() => learnedVisits(d)).toEqual([[], [1]])
  await d.guestKey('W', [primary])
  await expect.poll(() => today(d)).toEqual([[], []])
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await p.keyboard.press(mod + '+t')
  await field.pressSequentially('garde')
  await expect(field).toHaveValue('gardens.test/next')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await p.keyboard.press(mod + '+t')
  await field.pressSequentially('garde')
  await expect(p.locator('.command .result.selected')).toBeVisible()
  await expect(field).toHaveValue('garde')
  await expect(p.locator('.command .result').filter({ hasText: /Italian Gardens|\/next/ })).toHaveCount(
    0,
  )
  expect(await learnedVisits(d)).toEqual([[], [1]])
})

async function acceptCompletion(d: Desktop, destination: string) {
  await routeFixture(d)
  const p = d.page
  await p.evaluate(
    ({ profileId, url }) =>
      window.arc.request('visit', {
        profileId,
        page: { url, title: 'Private garden' },
        count: true,
        transition: 'typed',
      }),
    { profileId: (await d.snapshot()).spaces[0].profileId, url: destination },
  )
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.pressSequentially('garde')
  await expect(field).toHaveValue('gardens.test/next')
  await field.press('Enter')
  await d.ready('Italian Gardens')
}

test('accepting a completed address in New Tab matches its full destination rule', async ({
  desktop: d,
}) => {
  await acceptCompletion(d, routedAddress)
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await expect.poll(() => learnedVisits(d)).toEqual([[1], [1]])
})

test('an inline completion never forwards an undisplayed query or fragment to a different Profile', async ({
  desktop: d,
}) => {
  const personal = routedAddress + '?preview=1#notes'
  await acceptCompletion(d, personal)
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  expect(await d.guest('location.href')).toBe(personal)
  expect((await d.snapshot()).spaces[1].today).toEqual([])
})

test('a Command-click routed away from a visible sidebar keeps the source in place and the notice opens the new tab', async ({
  desktop: d,
}, info) => {
  await routes(d)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const note = p.locator('.toast')
  await d.guest('document.querySelector("input").value="Keep this draft"')
  await d.guestClick('#link', [primary])
  await expect(note).toHaveText('New Tab Created in Work')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep this draft')
  await expect.poll(() => today(d)).toEqual([[''], ['next']])
  const data = await d.snapshot()
  expect(data.items[data.spaces[1].today[0]]).toMatchObject({ unread: true })
  await d.snap(info.outputPath('routed-background.png'))
  await note.getByRole('button', { name: 'New Tab Created in Work' }).click()
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
  if (process.env.ARC_NATIVE_PAGES !== '0') expect(await d.guest('document.referrer')).toBe(d.url)
  await expect
    .poll(async () => 'unread' in (await d.snapshot()).items[data.spaces[1].today[0]])
    .toBe(false)
})

test('a middle-click that matches another Profile creates a fresh document with no opener or referrer', async ({
  desktop: d,
}) => {
  await routes(d, true)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guest('localStorage.setItem("test-profile","personal")')
  await d.guestClick('#link', [], undefined, 'middle')
  const note = p.locator('.toast')
  await expect(note).toHaveText('New Tab Created in Work')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await expect.poll(() => today(d)).toEqual([[''], ['next']])
  await note.getByRole('button', { name: 'New Tab Created in Work' }).click()
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
  expect(
    await d.guest('[localStorage.getItem("test-profile"),document.referrer,window.opener === null]'),
  ).toEqual([null, '', true])
})

test('a background link can reach a named Space through a redirect', async ({ desktop: d }) => {
  await routes(d)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const note = p.locator('.toast')
  await d.guest('document.querySelector("#link").href="/redirect"')
  await d.guestClick('#link', [], undefined, 'middle')
  await expect(note).toHaveText('New Tab Created in Work')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await expect.poll(() => today(d)).toEqual([[''], ['next']])
  await note.getByRole('button', { name: 'New Tab Created in Work' }).click()
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
})

test('a redirect cannot carry a running tab to another Profile and ordinary background links remain quiet', async ({
  desktop: d,
}) => {
  await routes(d, true)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guest(
    'document.querySelector("#link").href="/redirect"; localStorage.setItem("test-profile","personal")',
  )
  await d.guestClick('#link', [primary])
  await expect.poll(() => today(d)).toEqual([['', 'next'], []])
  await expect(p.locator('.toast')).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await p.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' }).first().click()
  await d.ready('Italian Gardens')
  expect(await d.guest('localStorage.getItem("test-profile")')).toBe('personal')
})

test('choosing a background tab while a short link resolves keeps the new page in the Space you selected', async ({
  desktop: d,
}) => {
  let finish: (() => void) | undefined
  const server = createServer((_req, res) => {
    finish = () => {
      res.writeHead(302, { Location: d.url + 'next' })
      res.end()
    }
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    await routes(d)
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/jump'
    await d.guest('document.querySelector("#link").href=' + JSON.stringify(address))
    await d.guestClick('#link', [primary])
    await expect.poll(() => !!finish).toBe(true)
    const tab = p.locator('.today .side-row.tab').nth(1)
    await tab.click()
    await expect(tab).toHaveClass(/current/)
    finish!()
    await d.ready('Italian Gardens')
    await expect(p.locator('.space-name')).toHaveText('Personal')
    await expect(p.locator('.toast')).toHaveCount(0)
    await expect.poll(() => today(d)).toEqual([['', 'next'], []])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
