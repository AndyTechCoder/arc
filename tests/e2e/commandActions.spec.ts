import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile } from '../../src/shared/workspace'
import { test, expect, mod, primary, type Desktop } from './browser'

async function studio(d: Desktop) {
  const data = createWorkspace()
  const other = newProfile('Studio')
  other.noteProvider = 'Word Doc'
  data.onboarded = true
  data.profiles.push(other)
  data.spaces[1].profileId = other.id
  data.lastSpaceId = data.spaces[1].id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.space-name').first()).toHaveText('Work')
  return data
}
async function choose(d: Desktop, title: string, fromGuest = false) {
  if (fromGuest) await d.guestKey('T', [primary])
  else await d.page.keyboard.press(mod + '+t')
  const field = d.page.locator('.command input')
  if (fromGuest) await field.pressSequentially('/ ' + title)
  else await field.fill('/ ' + title)
  await expect(d.page.locator('.command .scope')).toHaveText('Actions')
  await expect(d.page.locator('.result.selected strong').first()).toHaveText(title)
  await field.press('Enter')
}

test('direct creation stays in the current Profile and does not change the default note provider', async ({
  desktop: d,
}) => {
  const data = await studio(d)
  await d.app.evaluate(
    ({ session }, profiles) => {
      for (const { id, name } of profiles) {
        session
          .fromPartition('persist:arc-' + id)
          .protocol.handle(
            'https',
            (req) =>
              new Response(
                '<!doctype html><title>' +
                  name +
                  ' ' +
                  new URL(req.url).hostname +
                  '</title><p>Document</p>',
                { headers: { 'content-type': 'text/html' } },
              ),
          )
      }
    },
    data.profiles.map(({ id, name }) => ({ id, name })),
  )
  await choose(d, 'New Google Sheet')
  await d.ready('Studio sheet.new')
  await choose(d, 'New FigJam File', true)
  await d.ready('Studio figjam.new')
  await d.page.evaluate(() => window.arc.request('command', { id: 'newNote' }))
  await d.ready('Studio word.new')
  const after = await d.snapshot()
  expect(after.spaces[1].today.length).toBe(3)
  expect(after.spaces[0].today.length).toBe(0)
  expect(after.profiles[1].noteProvider).toBe('Word Doc')
})

test('Profile actions address the requesting Profile in a new and an existing Settings window', async ({
  desktop: d,
}) => {
  await studio(d)
  const opened = d.app.waitForEvent('window')
  await choose(d, 'Manage Search Settings')
  const settings = await opened
  const screen = settings.getByRole('dialog', { name: 'Search Settings' })
  await expect(screen).toBeVisible()
  await settings.keyboard.press('Escape')
  await expect(screen).toHaveCount(0)
  await expect(settings.locator('.profile-list [aria-pressed=true]')).toHaveAttribute(
    'aria-label',
    /^Studio /,
  )
  await settings.locator('.profile-list button[aria-pressed=false]').first().click()
  await expect(settings.locator('.profile-list [aria-pressed=true]')).toHaveAttribute(
    'aria-label',
    /^Default /,
  )
  const main = await d.app.browserWindow(d.page)
  await main.evaluate((w) => {
    w.show()
    w.focus()
  })
  await main.dispose()
  const next = d.app.waitForEvent('window')
  await choose(d, 'Manage Passwords')
  const manager = await next
  await expect(manager.getByRole('main')).toBeVisible()
  await expect(settings.locator('.profile-list [aria-pressed=true]')).toHaveAttribute(
    'aria-label',
    /^Studio /,
  )
  await expect(manager.getByRole('button', { name: 'Add password' })).toBeVisible()
})
test('Favorite Tab and Unfavorite Tab keep the same guest and saved home', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = await d.snapshot()
  const id = before.spaces[0].activeId!
  await d.guest('document.querySelector("input").value="Trastevere"')
  await choose(d, 'Favorite Tab', true)
  await expect.poll(async () => (await d.snapshot()).profiles[0].favorites).toContain(id)
  await d.ready('Hotel de Russie')
  await choose(d, 'Unfavorite Tab', true)
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned).toContain(id)
  const after = await d.snapshot()
  expect(after.profiles[0].favorites).not.toContain(id)
  expect(after.spaces[0].activeId).toBe(id)
  expect(after.items[id]).toMatchObject({ kind: 'tab', pages: [{ home: { url: d.url } }] })
  expect(await d.guest('document.querySelector("input").value')).toBe('Trastevere')
})

test('the split conversion command names the resulting layout', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const currentAxis = async () => {
    const data = await d.snapshot()
    const item = data.items[data.spaces[0].activeId!]
    return item.kind === 'tab' ? item.axis : undefined
  }
  await choose(d, 'Convert to Vertical Split View', true)
  await expect.poll(currentAxis).toBe('vertical')
  await choose(d, 'Convert to Horizontal Split View', true)
  await expect.poll(currentAxis).toBe('horizontal')
})
