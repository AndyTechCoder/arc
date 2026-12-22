import { test, expect } from './browser'
import { pick } from './nativeMenu'
import { addStudioProfile } from './studio'

test('current sites lists only this Profile’s live web hosts and Memory Saver respects Add, Edit and Remove', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const profiles = (await d.snapshot()).profiles
  await d.app.evaluate(
    ({ session }, ids) => {
      for (const id of ids)
        session
          .fromPartition('persist:arc-' + id)
          .protocol.handle(
            'https',
            (req) =>
              new Response(
                '<!doctype html><title>' + new URL(req.url).hostname + '</title><p>No timer needed</p>',
                { headers: { 'content-type': 'text/html' } },
              ),
          )
    },
    profiles.map((profile) => profile.id),
  )
  await p.clock.install({ time: Date.now() })
  await p.reload()
  await expect(p.locator('.side-row.current')).toHaveCount(1)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.open('https://private.work.test/path')
  await d.ready('private.work.test')
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await d.open('https://studio.example.test/desk')
  await d.ready('studio.example.test')
  await d.guest("window.scratch = 'running'")
  await d.open('https://studio.example.test/help')
  await d.ready('studio.example.test')
  await d.open('https://plain.test/news/')
  await d.ready('plain.test')
  await d.open('arc://settings/performance')
  const web = p.locator('.web-settings')
  const add = web.getByRole('button', { name: /Add to the .*always keep these sites active/ })
  await add.click()
  const modal = web.getByRole('dialog', { name: 'Add sites' })
  await expect(modal.getByRole('tab', { name: 'Add current sites' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(modal.getByRole('checkbox')).toHaveCount(2)
  await expect(modal.getByText('private.work.test')).toHaveCount(0)
  await expect(modal).not.toContainText('/desk')
  await modal.getByLabel('studio.example.test').check()
  await d.snap(info.outputPath('current-sites.png'))
  await modal.getByRole('button', { name: 'Add', exact: true }).click()
  const list = web.getByRole('list', { name: 'Always keep these sites active' })
  await expect(list).toHaveText('studio.example.test')
  await pick(d, () => list.getByRole('button').click(), ['Edit'])
  const edit = web.getByRole('dialog', { name: 'Edit site' })
  const site = edit.getByRole('textbox', { name: 'Site', exact: true })
  await expect(site).toHaveValue('studio.example.test')
  await site.fill('file:///not-an-exception')
  await expect(edit.getByText('Invalid URL')).toBeVisible()
  await expect(edit.getByRole('button', { name: 'Save' })).toBeDisabled()
  await site.fill('https://.studio.example.test/desk')
  await site.press('Enter')
  await expect(list).toHaveText('https://.studio.example.test/desk')
  expect((await d.snapshot()).profiles[1].activeSites).toBeUndefined()
  await p.clock.fastForward(31 * 60000)
  await expect(p.locator('webview')).toHaveCount(1)
  expect(await d.guest('window.scratch', 'webview')).toBe('running')
  await d.snap(info.outputPath('performance.png'))
  await pick(d, () => list.getByRole('button').click(), ['Remove'])
  await expect(web.getByText('No sites added')).toBeVisible()
  await p.clock.fastForward(2 * 60000)
  await expect(p.locator('webview')).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].activeSites).toBeUndefined()
})

test('manual sites deduplicate, keep the newest five visible and survive a restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open('arc://settings/performance')
  const web = d.page.locator('.web-settings')
  const add = web.getByRole('button', { name: /Add to the .*always keep these sites active/ })
  const modal = web.getByRole('dialog', { name: 'Add sites' })
  const manual = modal.getByRole('tab', { name: 'Add sites manually' })
  const site = modal.getByRole('textbox', { name: 'Site', exact: true })
  await add.click()
  await expect(manual).toHaveAttribute('aria-selected', 'true')
  await manual.press('ArrowLeft')
  await expect(modal).toContainText('No sites currently available')
  await modal.getByRole('tab', { name: 'Add current sites' }).press('ArrowRight')
  await site.fill('Example.com')
  await d.snap(info.outputPath('add-sites.png'))
  await site.press('Enter')
  await add.click()
  await site.fill('EXAMPLE.com/')
  await expect(modal.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  await site.press('Escape')
  await expect(modal).toHaveCount(0)
  for (let i = 0; i < 5; i++) {
    await add.click()
    await site.fill('work' + i + '.test')
    await site.press('Enter')
    await expect(modal).toHaveCount(0)
  }
  await expect(web.getByRole('listitem')).toHaveCount(5)
  await expect(web.getByRole('listitem').first()).toHaveText('work4.test')
  await web.getByRole('button', { name: 'Additional sites' }).click()
  await expect(web.getByRole('listitem')).toHaveCount(6)
  await d.restart()
  expect((await d.snapshot()).profiles[0].activeSites).toEqual([
    'example.com',
    ...Array.from({ length: 5 }, (_, i) => 'work' + i + '.test'),
  ])
})
