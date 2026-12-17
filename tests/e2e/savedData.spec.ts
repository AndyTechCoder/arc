import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { test, expect, type Desktop } from './browser'

const phrase = 'A throwaway passphrase just for this test'
const sample = 'Synthetic credential for example.org only'
const username = 'sample-041@example.org'
const card = '4242 4242 4242 4242'
async function preferences(d: Desktop) {
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }),
  )
  const page = await opened
  await expect(page.locator('.profiles-settings')).toBeVisible()
  return page
}
async function open(d: Desktop, profile: Page, name = 'Passwords') {
  const opened = d.app.waitForEvent('window')
  await profile.getByRole('button', { name, exact: true }).click()
  const manager = await opened
  manager.setDefaultTimeout(6500)
  await expect(manager.getByRole('main')).toBeVisible()
  await expect.poll(() => manager.evaluate(() => document.hasFocus())).toBe(true)
  return manager
}
async function create(manager: Page) {
  await manager.getByRole('button', { name: /^Add (password|payment method)$/ }).click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  await manager.getByRole('button', { name: 'Continue' }).click()
  await expect(manager.getByRole('dialog', { name: /Add/ })).toBeVisible()
}
async function unlock(manager: Page, pass = phrase) {
  await manager.getByRole('button', { name: 'Unlock saved data' }).click()
  await manager.getByLabel('Passphrase', { exact: true }).fill(pass)
  await manager.getByRole('button', { name: 'Unlock', exact: true }).click()
}
async function checkFiles(d: Desktop) {
  for (const name of ['Sidebar.json', 'Sidebar.json.bak', 'Library.sqlite', 'Library.sqlite-wal']) {
    const content = await readFile(join(d.profile, name)).catch(() => undefined)
    if (name === 'Library.sqlite' || name === 'Sidebar.json') expect(content).toBeDefined()
    if (!content) continue
    for (const text of [sample, phrase, username, card, card.replaceAll(' ', '')]) {
      expect(content.includes(text)).toBe(false)
      expect(content.includes(Buffer.from(text, 'utf16le'))).toBe(false)
    }
  }
}
test('Profiles stores only encrypted entries, hides secrets from the shell, locks and survives a relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await preferences(d)
  const manager = await open(d, page)
  expect(
    await manager.evaluate(() => [typeof window.arc, typeof window.require, location.protocol]),
  ).toEqual(['undefined', 'undefined', 'file:'])
  expect(await page.evaluate(() => typeof window.savedData)).toBe('undefined')
  expect(await d.page.evaluate(() => typeof window.savedData)).toBe('undefined')
  await create(manager)
  await manager.screenshot({ path: info.outputPath('new-password.png'), animations: 'disabled' })
  await manager.getByLabel('Site', { exact: true }).fill('https://example.org:8443/signin?not-stored')
  await manager.getByLabel('Username').fill(username)
  const field = manager.getByLabel('Password', { exact: true })
  await manager.getByRole('button', { name: 'Generate' }).click()
  expect((await field.inputValue()).length).toBe(24)
  await manager.getByRole('button', { name: 'Hide password' }).click()
  await field.fill(sample)
  await manager.getByLabel('Note').fill('Temporary account')
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.getByRole('status')).toHaveText('Password saved')
  const item = manager.getByRole('button', { name: /example.org:8443/ })
  await expect(item).toContainText(username)
  await expect(manager.locator('body')).not.toContainText(sample)
  await expect(manager.locator('body')).not.toContainText('not-stored')
  await item.click()
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveValue(sample)
  await manager.getByLabel('Note').fill('Revised')
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(item).toBeVisible()
  await manager.getByRole('button', { name: 'Lock saved data' }).click()
  await expect(item).toHaveCount(0)
  await unlock(manager, phrase + ' typo')
  await expect(manager.getByRole('alert')).toContainText('Couldn’t unlock')
  await manager.keyboard.press('Escape')
  await manager.close()
  await page.close()
  await checkFiles(d)
  await d.restart()
  const settings = await preferences(d)
  const reopened = await open(d, settings)
  await expect(reopened.locator('.entry')).toHaveCount(0)
  await unlock(reopened)
  await reopened.locator('.entry').click()
  await expect(reopened.getByLabel('Note')).toHaveValue('Revised')
  await reopened.getByRole('button', { name: 'Delete', exact: true }).click()
  await reopened.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(reopened.getByRole('status')).toHaveText('Password deleted')
  await expect(reopened.locator('.entry')).toHaveCount(0)
  await checkFiles(d)
})
test('card summary shows only the last four digits, disappears on lock and is isolated by Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const settings = await preferences(d)
  const manager = await open(d, settings, 'Credit Cards')
  await create(manager)
  await manager.screenshot({ path: info.outputPath('new-card.png'), animations: 'disabled' })
  await manager.getByLabel('Card number', { exact: true }).fill(card)
  await manager.getByLabel('Expiration year').selectOption(String(new Date().getFullYear() + 1))
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toContainText('Visa •••• 4242')
  await expect(manager.locator('body')).not.toContainText('424242')
  await manager.getByRole('button', { name: 'Menu', exact: true }).click()
  await manager.getByRole('button', { name: 'Passwords', exact: true }).click()
  await expect(manager.locator('.entry')).toHaveCount(0)
  await manager.getByRole('button', { name: 'Menu', exact: true }).click()
  await manager.getByRole('button', { name: 'Payment methods', exact: true }).click()
  await manager.locator('.entry').click()
  await expect(manager.getByLabel('Card number', { exact: true })).toHaveAttribute('type', 'password')
  await d.app.evaluate(({ powerMonitor }) => {
    powerMonitor.emit('lock-screen')
  })
  await expect(manager.getByRole('dialog')).toHaveCount(0)
  await expect(manager.getByRole('button', { name: 'Unlock saved data' })).toBeVisible()
  await manager.close()
  await checkFiles(d)
  await settings.getByRole('button', { name: 'Add Profile' }).click()
  await settings.getByLabel('Profile name').fill('Separate')
  await settings.getByRole('button', { name: 'Create Profile' }).click()
  const peer = await open(d, settings, 'Credit Cards')
  await expect(peer.getByRole('button', { name: 'Add payment method' })).toBeVisible()
  await expect(peer.locator('body')).not.toContainText('4242')
})
