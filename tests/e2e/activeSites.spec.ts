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
test('Memory Saver follows a selected level, remembers Off and only sleeps an idle page at its deadline', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.clock.install({ time: Date.now() })
  await p.reload()
  await expect(p.locator('.side-row.current')).toHaveCount(1)
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.open('arc://settings/performance')
  const web = p.locator('.web-settings')
  const toggle = web.getByRole('switch', { name: 'Memory Saver' })
  const options = web.getByRole('radiogroup', { name: 'Memory saver options' })
  const radio = (name: string) => options.getByRole('radio', { name })
  await expect(toggle).toBeChecked()
  await expect(radio('Custom timer')).toBeChecked()
  const minutes = web.getByLabel('Put inactive tabs to sleep after')
  await minutes.selectOption('60')
  await radio('Moderate').check()
  await expect(minutes).toHaveCount(0)
  await p.clock.fastForward(121 * 60000)
  await expect(p.locator('webview')).toHaveCount(1)
  await radio('Balanced (recommended)').check()
  await d.snap(info.outputPath('memory-levels.png'))
  await toggle.click()
  await expect(options).toHaveCount(0)
  await p.clock.fastForward(5 * 3600000)
  await expect(p.locator('webview')).toHaveCount(1)
  await toggle.click()
  await expect(radio('Balanced (recommended)')).toBeChecked()
  await radio('Custom timer').check()
  await expect(minutes).toHaveValue('60')
  await radio('Maximum').check()
  // Hidden time before enabling this level doesn't count toward it.
  await p.clock.fastForward(119 * 60000)
  await expect(p.locator('webview')).toHaveCount(1)
  await p.clock.fastForward(2 * 60000)
  await expect(p.locator('webview')).toHaveCount(0)
  await toggle.click()
  await d.restart()
  const settings = d.page.locator('.web-settings')
  const restored = settings.getByRole('switch', { name: 'Memory Saver' })
  await expect(restored).not.toBeChecked()
  await restored.click()
  await expect(settings.getByRole('radio', { name: 'Maximum' })).toBeChecked()
})
test('Moderate keeps a frequently revisited page while another tab sleeps, and a level change starts a fresh interval', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.clock.install({ time: Date.now() })
  await p.reload()
  await expect(p.locator('.side-row.current')).toHaveCount(1)
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.guest("window.liveNote='same document'")
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const rows = p.locator('.side-row.tab')
  const visit = async (title: string) => {
    await rows.filter({ hasText: title }).click()
    await d.ready(title)
  }
  for (let n = 0; n < 6; n++) {
    await visit('Hotel de Russie')
    if (n !== 5) await visit('Italian Gardens')
  }
  await d.open('arc://settings/performance')
  const options = p.getByRole('radiogroup', { name: 'Memory saver options' })
  await options.getByRole('radio', { name: 'Moderate' }).check()
  const live = p.locator('webview')
  await expect(live).toHaveCount(2)
  await p.clock.fastForward(361 * 60000)
  await expect(live).toHaveCount(1)
  expect(await d.guest('window.liveNote', 'webview')).toBe('same document')
  await options.getByRole('radio', { name: 'Maximum' }).check()
  await p.clock.fastForward(119 * 60000)
  await expect(live).toHaveCount(1)
  await p.clock.fastForward(2 * 60000)
  await expect(live).toHaveCount(0)
  await expect(rows.filter({ hasText: 'Hotel de Russie' })).toHaveCount(1)
})

test('Inactive tabs appearance marks an unloaded document until wake, without marking unopened pins', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.clock.install({ time: Date.now() })
  await p.reload()
  await expect(p.locator('.side-row.current')).toHaveCount(1)
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.open('arc://settings/performance')
  const toggle = p.locator('.web-settings').getByRole('switch', { name: 'Inactive tabs appearance' })
  const row = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  const circle = row.locator('.inactive-site-icon circle')
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(p.locator('.inactive-site-icon')).toHaveCount(0)
  // Opening Settings moves the previous row down. Let that slide
  // finish before comparing its position and title with the ring on.
  const layout = () =>
    row.evaluate(async (row) => {
      await Promise.allSettled(
        row
          .getAnimations()
          .filter((a) => a.id === 'sidebar-row-motion')
          .map((a) => a.finished),
      )
      const { x, y, width, height } = row.getBoundingClientRect()
      const title = row.querySelector('.row-title')!.getBoundingClientRect()
      return { x, y, width, height, titleX: title.x }
    })
  const bounds = await layout()
  await p.clock.fastForward(31 * 60000)
  await expect(p.locator('webview')).toHaveCount(0)
  await expect(circle).toBeVisible()
  await expect(row).toHaveAccessibleDescription('Inactive tab')
  await expect(p.locator('.inactive-site-icon')).toHaveCount(1)
  expect(await layout()).toEqual(bounds)
  await p.clock.fastForward(1500)
  await d.snap(info.outputPath('inactive-tab.png'))
  await toggle.click()
  await expect(circle).toHaveCount(0)
  await expect(p.locator('webview')).toHaveCount(0)
  await toggle.click()
  await expect(circle).toBeVisible()
  await row.click()
  await d.ready('Hotel de Russie')
  await expect(circle).toHaveCount(0)
  await d.restart()
  await d.open('arc://settings/performance')
  await expect(
    d.page.locator('.web-settings').getByRole('switch', { name: 'Inactive tabs appearance' }),
  ).toBeChecked()
  await expect(d.page.locator('.inactive-site-icon')).toHaveCount(0)
})

test('performance alerts and automatic pausing can be changed independently of Memory Saver', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open('arc://settings/performance')
  const toggle = (name: string) =>
    d.page.locator('.web-settings').getByRole('switch', { name, exact: true })
  const alerts = 'Performance issue alerts'
  const automatic = 'Pause busy background tabs'
  await expect(toggle(alerts)).not.toBeChecked()
  await expect(toggle(automatic)).toBeChecked()
  await toggle(alerts).click()
  await toggle(automatic).click()
  await expect(toggle('Memory Saver')).toBeChecked()
  await toggle('Memory Saver').click()
  await expect(toggle(alerts)).toBeChecked()
  await d.snap(info.outputPath('performance-general.png'))
  await d.restart()
  await expect(toggle(alerts)).toBeChecked()
  await expect(toggle(automatic)).not.toBeChecked()
  await expect(toggle('Memory Saver')).not.toBeChecked()
  await toggle('Memory Saver').click()
  await expect(toggle(automatic)).not.toBeChecked()
})
