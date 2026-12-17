import { test, expect } from './browser'
import { pick } from './nativeMenu'

test('an opt-in GitHub feed creates sleeping tabs, shows check details and can be disconnected without losing a pin', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.app.evaluate(({ net }) => {
    const requests: string[] = []
    Object.assign(globalThis, { testFeed: requests })
    net.fetch = async (resource, options) => {
      const url = new URL(String(resource))
      if (
        url.hostname !== 'api.github.com' ||
        options?.credentials !== 'omit' ||
        options.redirect !== 'error'
      )
        throw Error('Unexpected network request')
      requests.push(url.pathname)
      const respond = (data: unknown) =>
        new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
      if (url.pathname === '/search/issues') {
        const review = url.searchParams.get('q')?.includes('review-requested:')
        return respond({
          items: [
            {
              html_url: 'https://github.com/rome-travel/maps/pull/' + (review ? 52 : 51),
              state: 'open',
              title: review ? 'Villa Borghese walking paths' : 'New hotel guide',
              comments: review ? 2 : 0,
              updated_at: '2026-12-16T01:30:00Z',
              user: { login: review ? 'james' : 'ada' },
              pull_request: {},
            },
          ],
        })
      }
      if (url.pathname.endsWith('/check-runs'))
        return respond({
          check_runs: [{ name: 'Desktop tests', id: 633, status: 'completed', conclusion: 'failure' }],
        })
      return respond({
        state: 'open',
        changed_files: 9,
        additions: 74,
        deletions: 8,
        head: { sha: 'e'.repeat(40) },
      })
    }
  })
  const calls = () => d.app.evaluate(() => Reflect.get(globalThis, 'testFeed'))
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  const panel = p.getByRole('dialog', { name: 'GitHub Live Folder' })
  const save = panel.getByRole('button', { name: 'Create Live Folder' })
  await expect(save).toBeDisabled()
  await panel.getByLabel('GitHub username').fill('@ada')
  await panel.getByPlaceholder('owner/repository').fill('Rome-Travel/Maps')
  await expect(save).toBeEnabled()
  expect(await calls()).toEqual([])
  await d.snap(info.outputPath('live-settings.png'))
  await save.click()
  const folder = p.locator('.side-row.folder').filter({ hasText: 'Pull Requests' })
  const rows = p.locator('.side-row.pull-row')
  await expect(rows).toHaveCount(2)
  const data = await d.snapshot()
  const pulled = Object.values(data.items).filter((i) => i.kind === 'tab' && i.pull)
  expect(pulled).toHaveLength(2)
  expect(pulled.every((i) => i.kind === 'tab' && i.sleeping)).toBe(true)
  await expect(p.locator('webview')).toHaveCount(0)
  expect(await p.locator('.space-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await rows.filter({ hasText: 'james' }).hover()
  const card = p.getByRole('dialog', { name: 'Pull request' })
  await expect(card).toContainText('Review requested')
  await expect(card).toContainText('Desktop tests')
  await expect(card).toContainText('9 files')
  expect(await calls()).toHaveLength(4)
  await d.snap(info.outputPath('pull-preview.png'))
  await p.mouse.move(103, 545)
  await expect(card).toHaveCount(0)
  await pick(d, folder, ['Delete'])
  const sheet = p.getByRole('dialog', { name: 'Delete your GitHub Live Folder?' })
  await expect(sheet).toContainText(
    'You can restore this folder at any time by right-clicking the sidebar.',
  )
  await d.snap(info.outputPath('delete-live.png'))
  expect(await sheet.boundingBox()).toMatchObject({ width: 450, height: 273 })
  await p.keyboard.press('Escape')
  await expect(rows).toHaveCount(2)
  await pick(d, folder, ['Delete'])
  await sheet.getByRole('button', { name: 'Delete Folder' }).click()
  await expect(folder).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].previousGitHub?.feed.login).toBe('ada')
  const requestsBefore = (await calls()).length
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  await expect(panel.getByLabel('GitHub username')).toHaveValue('ada')
  await expect(panel.getByPlaceholder('owner/repository')).toHaveValue('Rome-Travel/Maps')
  expect(await calls()).toHaveLength(requestsBefore)
  await panel.getByRole('button', { name: 'Restore Live Folder' }).click()
  await expect(rows).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].previousGitHub).toBeUndefined()
  await pick(d, folder, ['Edit Live Folder…'])
  await panel.getByText('Stop updates and keep tabs').click()
  await expect(rows).toHaveCount(0)
  await expect(p.locator('.side-row').filter({ hasText: 'New hotel guide' })).toHaveCount(1)
  await d.restart()
  await expect(d.page.locator('.side-row').filter({ hasText: 'Villa Borghese' })).toHaveCount(1)
  await expect(d.page.locator('webview')).toHaveCount(0)
})
