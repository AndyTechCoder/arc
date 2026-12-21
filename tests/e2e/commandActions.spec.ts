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
