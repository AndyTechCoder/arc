import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Page } from 'playwright'
import { Desktop, test, expect, primary } from './browser'
import { applicationAction, focusNativeWindow as focus } from './nativeMenu'
import { writeArcFolder } from '../arcSwitch'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const status = (page: Page) =>
  page
    .locator('.member-pane h3')
    .filter({ hasText: 'Sync Sidebar' })
    .locator('xpath=following-sibling::div[1]')
    .locator('.pref-field')
    .first()
async function settings(d: Desktop, folder: string) {
  await d.app.evaluate(({ dialog, clipboard }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    // Never put even a disposable test card on the desktop clipboard.
    let text = ''
    clipboard.readText = async () => text
    clipboard.writeText = async (value) => {
      text = value
    }
  }, folder)
  await focus(d, d.page)
  const [page] = await Promise.all([
    // A guest from startup can finish attaching while the native
    // Settings window opens. Only accept the actual Settings surface.
    d.app.waitForEvent('window', {
      timeout: 12000,
      predicate: (candidate) =>
        candidate
          .locator('.settings-window')
          .waitFor({ timeout: 9500 })
          .then(
            () => true,
            () => false,
          ),
    }),
    applicationAction(d, 'settings'),
  ])
  page.setDefaultTimeout(7000)
  await page.locator('.member-print canvas').waitFor()
  await focus(d, page)
  return page
}
async function choose(page: Page) {
  await button(page, 'Turn On…').click()
  await button(page, 'Choose Folder…').click()
}
async function phrase(d: Desktop, page: Page) {
  await button(page, 'Copy Phrase').click()
  await button(page, 'Copied').waitFor()
  const secret = await d.app.evaluate(async ({ clipboard }) => clipboard.readText())
  expect(/^([0-9A-Z]{7}-){7}[0-9A-Z]{7}$/.test(secret)).toBe(true)
  return secret
}
async function start(d: Desktop, page: Page) {
  const key = await phrase(d, page)
  await expect(button(page, 'Turn On')).toBeDisabled()
  await page.getByRole('checkbox', { name: /saved my Recovery Card/ }).click()
  await button(page, 'Turn On').click()
  await expect(status(page)).toContainText('Sync is on')
  await expect(page.locator('.recovery-print')).toHaveCount(0)
  return key
}
test('Recovery Card saves only outside the sync directory, unlocks after a restart and stays out of exports', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const folder = join(d.profile, 'Drive')
  const dir = join(folder, 'Arc Rebuilt Sync')
  const card = join(d.profile, 'Card.png')
  await mkdir(folder)
  const page = await settings(d, folder)
  await button(page, 'Turn On…').click()
  await expect(page.getByRole('dialog')).toContainText('iCloud Drive')
  await page.screenshot({ animations: 'disabled', path: info.outputPath('sync-choose.png') })
  await button(page, 'Choose Folder…').click()
  await expect(page.locator('.recovery-print')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await readdir(folder)).toEqual([])
  await choose(page)
  // A cloud client creates the destination while the Card is visible.
  await mkdir(dir)
  const select = (file: string) =>
    d.app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    }, file)
  await select(join(dir, 'Secret.png'))
  await button(page, 'Save Card…').click()
  await expect(page.getByRole('alert')).toContainText('outside')
  expect(await readdir(dir)).toEqual([])
  await rm(dir, { recursive: true })
  await select(card)
  await button(page, 'Save Card…').click()
  await button(page, 'Saved').waitFor()
  const picture = await readFile(card)
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1080, 612])
  const key = await start(d, page)
  const files = await readdir(dir)
  expect(files).toHaveLength(2)
  for (const name of files) expect((await readFile(join(dir, name))).includes(key)).toBe(false)
  const config = join(d.profile, 'Sidebar Sync.json')
  expect((await readFile(config)).includes(key)).toBe(false)
  expect(JSON.stringify(await d.snapshot()).includes(key)).toBe(false)
  expect((await d.snapshot()).media).toEqual([])
  await button(page, 'Manage…').click()
  await button(page, 'Pause').click()
  await expect(status(page)).toContainText('Sync paused')
  await d.restart()
  const again = await settings(d, folder)
  await expect(status(again)).toContainText('Sync locked')
  await button(again, 'Unlock…').click()
  const input = again.getByRole('dialog').locator('input')
  await input.fill('not-a-recovery-card')
  await button(again, 'Unlock').click()
  await expect(again.getByRole('alert')).toContainText('Recovery Phrase')
  await input.fill(key.toLowerCase().replaceAll('-', ' '))
  await input.press('Enter')
  await expect(status(again)).toContainText('Sync paused')
  await button(again, 'Manage…').click()
  await button(again, 'Resume').click()
  await expect(status(again)).toContainText('Sync is on')
  await again.screenshot({ animations: 'disabled', path: info.outputPath('sync-manage.png') })
  await button(again, 'View Card…').click()
  expect((await phrase(d, again)) === key).toBe(true)
  await button(again, 'Done').click()
  await button(again, 'Manage…').click()
  await button(again, 'Turn Off…').click()
  await expect(status(again)).toContainText('Sync is on')
  await button(again, 'Turn Off').click()
  await expect(status(again)).toContainText('Sync is off')
  expect((await readdir(d.profile)).some((s) => s.startsWith('Sidebar Sync'))).toBe(false)
  expect(await readdir(dir)).toEqual(files)
})

test('two encrypted sidebars merge and stop for review when a remote deletion affects a live tab', async ({
  desktop: d,
}) => {
  test.setTimeout(85000)
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const temp = await mkdtemp(join(tmpdir(), 'arc-pair-'))
  const folder = join(temp, 'Drive')
  const other = new Desktop(join(temp, 'peer'), d.url)
  try {
    await mkdir(folder)
    const first = await settings(d, folder)
    await choose(first)
    const key = await start(d, first)
    await other.launch()
    await other.skip()
    const second = await settings(other, folder)
    await choose(second)
    const input = second.getByRole('dialog').locator('input')
    await input.fill('invalid')
    await button(second, 'Continue').click()
    await expect(second.getByRole('alert')).toContainText('Recovery Phrase')
    await input.fill(key)
    await input.press('Enter')
    await expect(second.getByRole('dialog')).toContainText('2 Spaces')
    await button(second, 'Merge Sidebars').click()
    await expect(status(second)).toContainText('2 devices')
    await expect(status(first)).toContainText('2 devices')
    expect((await other.snapshot()).spaces).toHaveLength(2)
    const target = other.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' })
    await expect(target).toHaveCount(1)
    await button(second, 'Manage…').click()
    await button(second, 'Pause').click()
    await expect(status(second)).toContainText('Sync paused')
    await focus(other, other.page)
    await target.click()
    await other.ready('Hotel de Russie')
    await other.guestKey('W', [primary])
    await expect(target).toHaveCount(0)
    const active = d.page.locator('.side-row.current').filter({ hasText: 'Hotel de Russie' })
    await expect(active).toBeVisible()
    await focus(other, second)
    await button(second, 'Resume').click()
    await expect(status(first)).toContainText('Review changes', { timeout: 18000 })
    await focus(d, first)
    await button(first, 'Manage…').click()
    await button(first, 'Review Changes…').click()
    await expect(first.getByRole('dialog')).toContainText('1 open tab and 1 Peek')
    await expect(first.getByRole('dialog')).not.toContainText('Italian Gardens')
    await expect(other.page.locator('.side-row').filter({ hasText: 'Italian Gardens' })).toHaveCount(0)
    await expect(first.getByRole('listitem')).toContainText('Hotel de Russie')
    await button(first, 'Cancel').click()
    await expect(active).toBeVisible()
    await button(first, 'Manage…').click()
    await button(first, 'Review Changes…').click()
    await focus(other, other.page)
    await other.open(d.url + 'elsewhere')
    await other.ready('Around Rome')
    await expect(button(first, 'Update List')).toBeVisible({ timeout: 18000 })
    await expect(active).toBeVisible()
    // Opening the tab and receiving its title can produce two changes.
    // Finish publishing the title and read that version before reviewing.
    // A later edit must still invalidate the user's single approval.
    await expect(other.page.locator('.side-row.current')).toContainText('Around Rome')
    await focus(other, second)
    await button(second, 'Sync Now').click()
    await expect(button(second, 'Sync Now')).toBeEnabled()
    await focus(d, first)
    const refreshed = await first.evaluate(() => window.arc.request('sidebarSync', { op: 'run' }))
    expect(refreshed.error).toBeUndefined()
    expect(refreshed.status.phase).toBe('waiting')
    await button(first, 'Update List').click()
    await expect(first.getByRole('listitem')).toContainText('Hotel de Russie')
    await focus(d, d.page)
    await d.guestClick('input')
    await d.guest(`document.querySelector('input').value='Only on this device'
        window.asked=0
        window.onbeforeunload=()=>{window.asked++;return 'Stay'}
        true`)
    await d.app.evaluate(({ dialog }) => {
      let cancel = true
      dialog.showMessageBoxSync = () => {
        if (cancel) {
          cancel = false
          return 0
        }
        return 1
      }
    })
    await focus(d, first)
    const result = await first.evaluate(
      (token) => window.arc.request('sidebarSync', { op: 'apply', token }),
      refreshed.status.review!.token,
    )
    expect(result.status.phase).toBe('waiting')
    expect(await d.guest("[window.asked, document.querySelector('input').value]")).toEqual([
      1,
      'Only on this device',
    ])
    await expect(active).toBeVisible()
    await button(first, 'Apply Changes').click()
    await expect(status(first)).toContainText('Sync is on')
    await expect(active).toHaveCount(0)
    await expect(d.page.locator('.side-row').filter({ hasText: 'Around Rome' })).toHaveCount(1)
    await focus(d, d.page)
    await d.open(d.url + 'next')
    await d.ready('Italian Gardens')
    await expect(other.page.locator('.side-row').filter({ hasText: 'Italian Gardens' })).toHaveCount(1, {
      timeout: 18000,
    })
    expect(other.errors).toEqual([])
  } finally {
    if (other.running) await other.shutdown()
    await rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
  }
})

for (const share of [false, true])
  test(
    'an existing sidebar sync ' +
      (share ? 'continues only with consent' : 'pauses before new links are published') +
      ' during an Arc switch',
    async ({ desktop: d }) => {
      await d.skip()
      const folder = join(d.profile, 'Drive')
      await mkdir(folder)
      const prefs = await settings(d, folder)
      await choose(prefs)
      await start(d, prefs)
      const root = join(d.profile, 'Arc Fixture')
      writeArcFolder(root)
      await d.app.evaluate(({ dialog }, root) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      }, root)
      // Window activation and Cocoa's menu validation can straddle two
      // event-loop turns. Assert both directions before invoking the command.
      const switchEnabled = () =>
        d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('switchArc')?.enabled)
      await expect.poll(switchEnabled).toBe(false)
      await focus(d, d.page)
      await expect.poll(switchEnabled).toBe(true)
      await applicationAction(d, 'switchArc')
      const dialog = d.page.getByRole('dialog', { name: 'Switch from Arc' })
      const control = (name: string) => dialog.getByRole('button', { name, exact: true })
      await control('Choose Arc Folder…').click()
      await control('Continue').click()
      const checkbox = dialog.getByRole('checkbox', { name: /Keep syncing my sidebar/ })
      await expect(checkbox).not.toBeChecked()
      if (share) await checkbox.click()
      await expect(status(prefs)).toContainText('Sync is on')
      await control('Start Switch').click()
      await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
      await expect(status(prefs)).toContainText(share ? 'Sync is on' : 'Sync paused')
      if (!share) await expect(dialog).toContainText('Sidebar sync was paused')
      const config = JSON.parse(await readFile(join(d.profile, 'Sidebar Sync.json'), 'utf8'))
      expect(config.paused).toBe(!share)
      expect((await d.snapshot()).spaces.some((s) => s.name === 'Fieldwork')).toBe(true)
    },
  )
