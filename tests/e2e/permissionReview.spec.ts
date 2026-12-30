import { test, expect, type Desktop } from './browser'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { permissionWeek } from '../../src/shared/unusedPermissions'

const day = 86_400_000
const expired = permissionWeek(Date.now() - 65 * day)
const origin = 'https://garden.example'
const other = 'http://localhost:9001'
const root = 'arc://settings/content'

async function start(d: Desktop, active = true) {
  const data = createWorkspace()
  data.onboarded = true
  const p = data.profiles[0]
  if (!active) p.removeUnusedPermissions = false
  p.sites[origin] = {
    permissions: { geolocation: 'allow', 'media:video': 'allow', notifications: 'allow', sound: 'deny' },
    permissionChanges: {
      geolocation: expired,
      'media:video': expired,
      notifications: expired,
      sound: expired,
    },
    permissionVisits: { geolocation: expired, 'media:video': expired },
    zoom: 1.5,
  }
  p.sites[other] = {
    permissions: { 'media:audio': 'allow' },
    permissionVisits: { 'media:audio': expired },
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  return async () => (await d.snapshot()).profiles[0]
}

test('Safety Check lists removed decisions, restores just one site and lets the user undo either choice', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const profile = await start(d)
  const initial = (await profile()).sites
  expect(initial[origin]?.permissions).toEqual({ notifications: 'allow', sound: 'deny' })
  expect(initial[origin].zoom).toBe(1.5)
  expect(initial[other].permissions).toBeUndefined()
  await d.open(root)
  const web = d.page.locator('.web-settings:visible')
  const button = (name: string) => web.getByRole('button', { name, exact: true })
  const undo = d.page.locator('.toast').getByRole('button', { name: 'Undo' })
  await expect(web.getByText('Permissions removed from 2 sites')).toBeVisible()
  await d.snap(info.outputPath('site-settings-permission-review.png'))
  await button('Go to Safety Check').click()
  await expect(web).toHaveAttribute('data-route', 'safetyCheck')
  const rows = web.locator('.ws-review-site')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: origin })).toContainText('removed location, camera.')
  const restore = button('Allow permissions again for ' + origin)
  await d.snap(info.outputPath('safety-check.png'))
  await restore.click()
  await expect(rows).toHaveCount(1)
  await undo.click()
  await expect(rows).toHaveCount(2)
  expect((await profile()).sites[origin].permissions).toEqual(initial[origin].permissions)
  await restore.click()
  await expect(web.getByText('Permissions removed from 1 site')).toBeVisible()
  await button('Got it').click()
  await expect(rows).toHaveCount(0)
  await undo.click()
  await expect(rows).toHaveCount(1)
  await button('Got it').click()
  await expect(web.getByText('No recently removed permissions to review')).toBeVisible()
  await button('Back to Site settings').click()
  await expect(web).toHaveAttribute('data-route', 'content')
  await expect(button('Go to Safety Check')).toHaveCount(0)
  await d.restart()
  const after = (await profile()).sites
  expect(after[origin].permissions).toEqual({
    geolocation: 'allow',
    'media:video': 'allow',
    notifications: 'allow',
    sound: 'deny',
  })
  expect(after[origin].permissionVisits).toEqual({ geolocation: 'keep', 'media:video': 'keep' })
  expect(after[other]).toBeUndefined()
})

test('turning off permission cleanup preserves grants and returning before a wake refreshes only the visited site', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const profile = await start(d, false)
  expect((await profile()).sites[other].permissions).toEqual({ 'media:audio': 'allow' })
  await d.open(root)
  const web = d.page.locator('.web-settings:visible')
  const toggle = web.getByRole('switch', { name: 'Automatically remove permissions from unused sites' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await d.snap(info.outputPath('site-settings-cleanup.png'))
  const here = new URL(d.url).origin
  const current = permissionWeek(Date.now())
  await expect
    .poll(async () => (await profile()).sites[other].permissionVisits?.['media:audio'])
    .toBe(current)
  await toggle.click()
  await expect.poll(async () => (await profile()).sites[other].permissionVisits).toBeUndefined()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await d.shutdown()
  const data = JSON.parse(await readFile(join(d.profile, 'Sidebar.json'), 'utf8'))
  const p = data.profiles[0]
  p.sites[here] = {
    permissions: { keyboardLock: 'allow' },
    permissionVisits: { keyboardLock: current - 35 * day },
  }
  p.sites[other].permissionVisits['media:audio'] = current - 35 * day
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect
    .poll(async () => (await profile()).sites[here].permissionVisits?.keyboardLock)
    .toBe(current)
  await d.app.evaluate(
    ({ powerMonitor }, when) => {
      const saved = Date.now
      try {
        Date.now = () => when
        powerMonitor.emit('resume')
      } finally {
        Date.now = saved
      }
    },
    current + 35 * day,
  )
  await expect.poll(async () => (await profile()).sites[other].permissions).toBeUndefined()
  expect((await profile()).sites[here].permissions?.keyboardLock).toBe('allow')
  expect((await profile()).sites[origin].permissions?.geolocation).toBe('allow')
})
