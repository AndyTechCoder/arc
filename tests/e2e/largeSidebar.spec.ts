import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newFolder, pageFor, tabFor } from '../../src/shared/workspace'
import { test, expect, mod, type Desktop } from './browser'

async function journal(d: Desktop) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const space = data.spaces[0]
  const parent = newFolder('Trips')
  const child = newFolder('Rome')
  data.items[parent.id] = parent
  data.items[child.id] = child
  space.pinned.push(parent.id)
  parent.children.push(child.id)
  for (let i = 0; i < 1200; i++) {
    const name = i === 389 ? 'Piazza Doria' : 'Article ' + i
    const page = pageFor(d.url + 'page/' + i, name)
    const tab = tabFor(page)
    tab.name = name
    tab.sleeping = true
    data.items[tab.id] = tab
    if (i < 600) {
      page.home = { url: page.url, title: name }
      child.children.push(tab.id)
    } else {
      const group = Math.floor(i / 40)
      tab.todayGroup = { id: 'topic-' + group, title: 'Topic ' + group }
      space.today.push(tab.id)
    }
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const box = p.locator('.space-scroll')
  const top = p.locator('.side-row.current')
  await expect(top).toContainText('Getting Started')
  await expect(p.locator('.sidebar-row-gap').first()).toBeAttached()
  return { p, box, top, first: child.children[0], last: space.today.at(-1)! }
}

test('a large Space keeps exact nested offsets, group heights, scroll memory and jump targets', async ({
  desktop: d,
}) => {
  const { p, box, top, first, last } = await journal(d)
  const rows = box.locator('.side-row')
  const row = (id: string) => box.locator('[data-item="' + id + '"]')
  const height = () => box.evaluate((v) => v.scrollHeight)
  const before = await height()
  expect(await rows.count()).toBeLessThan(100)
  expect(before).toBeGreaterThan(1200 * 41)
  const header = box.getByRole('button', { name: 'Trips', exact: true })
  const indent = (await row(first).boundingBox())!.x - (await header.boundingBox())!.x
  expect(indent).toBe(32)
  await header.click()
  await expect.poll(height).toBe(before - 601 * 41)
  await header.click()
  await expect.poll(height).toBe(before)
  await box.evaluate((el) => {
    el.scrollTop = 41 * 300
  })
  const here = box.getByRole('button', { name: 'Article 300', exact: true })
  await expect(here).toBeInViewport()
  expect((await here.boundingBox())!.x - (await header.boundingBox())!.x).toBe(indent)
  expect(await height()).toBe(before)
  const jump = p.getByRole('button', { name: 'Scroll to Current Tab' })
  await expect(jump).toBeVisible()
  await box.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(row(last)).toBeInViewport()
  // The final heading is forty rows before the end of the list.
  await box.evaluate((el) => {
    el.scrollTop = el.scrollHeight - 49 * 41
  })
  const heading = box.locator('.today-group').filter({ hasText: 'Topic 29' })
  await expect(heading).toBeInViewport()
  await expect(heading).toHaveCSS('height', '36px')
  await box.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(row(last)).toBeInViewport()
  expect(await rows.count()).toBeLessThan(100)
  expect(await height()).toBe(before)
  await p.getByLabel('Switch to Work').click()
  await p.getByLabel('Switch to Personal').click()
  await expect(row(last)).toBeInViewport()
  await jump.click()
  await expect(top).toBeInViewport()
  await expect(jump).toHaveCount(0)
  expect(await height()).toBe(before)
})

test('the sidebar search ring crosses both ends of an unmounted range and Command Bar selects a distant pin', async ({
  desktop: d,
}) => {
  const { p, box, top, last } = await journal(d)
  const ring = p.locator('#sidebar-key-target')
  await p.evaluate(() => window.arc.request('command', { id: 'reveal' }))
  const field = p.getByRole('textbox', { name: 'Search Sidebar' })
  await expect(field).toBeFocused()
  await field.press('ArrowUp')
  await expect(ring).toHaveAttribute('data-item', last)
  await expect(ring).toBeInViewport()
  await field.press('ArrowDown')
  await expect(ring).toHaveAccessibleName('Getting Started')
  await expect(ring).toBeInViewport()
  await field.press('Escape')
  await p.keyboard.press(mod + '+t')
  const input = p.locator('.command input')
  await input.fill('Piazza Doria')
  await expect(p.locator('.result.selected')).toContainText('Piazza Doria')
  await input.press('Enter')
  await d.ready('A postcard from Rome')
  await expect(top).toHaveAccessibleName('Piazza Doria')
  await expect(top).toBeInViewport()
  await d.guest("document.querySelector('input').value='Pending approval'")
  await box.evaluate((v) => {
    v.scrollTop = v.scrollHeight
  })
  await expect(p.getByRole('button', { name: 'Scroll to Current Tab' })).toBeVisible()
  await p.evaluate(() => window.arc.request('command', { id: 'reveal' }))
  await expect(top).toBeInViewport()
  await expect(field).toBeFocused()
  await field.press('ArrowUp')
  await expect(ring).toHaveAccessibleName('Article 388')
  await field.press('Escape')
  expect(await d.guest("document.querySelector('input').value")).toBe('Pending approval')
})
