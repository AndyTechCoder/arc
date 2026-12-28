import type { Locator } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Workspace } from '../../src/shared/types'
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
  return { p, box, top, first: child.children[0], second: child.children[1], last: space.today.at(-1)! }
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

test('a large Space preserves two window selections and saves the warm visit on quit', async ({
  desktop: d,
}) => {
  const { p, first, second } = await journal(d)
  const selector = (id: string) => '.side-row[data-item="' + id + '"]'
  for (const id of [first, second]) {
    await p.locator(selector(id)).click()
    await expect(p.locator(selector(id))).toHaveClass(/current/)
    await d.ready('A postcard from Rome')
  }
  const created = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+n')
  const other = await created
  await expect(other.locator('.command input')).toBeVisible()
  await other.keyboard.press('Escape')
  await expect(other.locator('.command input')).toHaveCount(0)
  // A new window can reveal the New Tab row below all 600 pins.
  await other.locator('.space-scroll').evaluate((box) => {
    box.scrollTop = 0
  })
  await expect(other.locator(selector(first))).toBeInViewport()
  await other.locator(selector(first)).click()
  await expect(other.locator(selector(first))).toHaveClass(/current/)
  await expect(p.locator(selector(second))).toHaveClass(/current/)
  const after = await d.snapshot()
  const visit = after.tabTimes?.[first]
  expect(visit).toBeGreaterThan(0)
  expect(after.spaces[0].activeId).toBe(first)
  const main = await d.app.browserWindow(other)
  const closed = other.waitForEvent('close')
  await main.evaluate((win) => win.close())
  await closed
  await main.dispose()
  await expect(p.locator(selector(second))).toHaveClass(/current/)
  await d.shutdown()
  const disk: Workspace = JSON.parse(await readFile(join(d.profile, 'Sidebar.json'), 'utf8'))
  expect(disk).not.toHaveProperty('tabTimes')
  expect(disk.items[first]).toMatchObject({ lastActive: visit })
  await d.launch()
  await expect(d.page.locator('.side-row.current')).toBeVisible()
  expect((await d.snapshot()).items[first]).toMatchObject({ lastActive: visit })
})

// Use event capture and bubbling in the renderer to exclude Playwright's
// waits for scrolling and visibility. Report the handler first, then the
// time until two frames have elapsed, including any late suggestions.
async function measureAction(target: Locator, text?: string) {
  const watch = await target.evaluateHandle(
    (_, typing) => ({
      times: new Promise<number[]>((resolve) => {
        window.addEventListener(
          typing ? 'input' : 'pointerdown',
          () => {
            const start = performance.now()
            window.addEventListener(
              typing ? 'input' : 'mousedown',
              () => {
                const commit = performance.now()
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve([commit - start, performance.now() - start])),
                )
              },
              { once: true },
            )
          },
          { capture: true, once: true },
        )
      }),
    }),
    text !== undefined,
  )
  try {
    if (text === undefined) await target.click()
    else await target.fill(text)
    return await watch.evaluate((handle) => handle.times)
  } finally {
    await watch.dispose()
  }
}

// Opt in to the long run outside normal CI. Timings are observations,
// never pass or fail criteria for machines with different CPU speeds.
if (process.env.ARC_BENCHMARK_TABS)
  test('large switch benchmark', async ({ desktop: d }) => {
    test.setTimeout(180_000)
    const n = Number(process.env.ARC_BENCHMARK_TABS)
    if (!Number.isInteger(n) || n < 500 || n > 30000) throw Error('Use 500 to 30000 rows.')
    const data = createWorkspace()
    data.onboarded = true
    data.settings.animations = false
    const space = data.spaces[0]
    const ids: string[] = []
    // Mix inboxes, international titles, repeats and custom names.
    // The activated rows stay on the fixture server in both variants.
    const mixed = process.env.ARC_BENCHMARK_QUERIES === 'mixed'
    const subjects = [
      ['post.example', 'Inbox · Warsaw'],
      ['studio.example', 'Postcard'],
      ['xn--bcher-kva.example', 'Bücher aus Köln'],
      ['maps.example', 'A weekend in Porto'],
      ['reading.example', 'The places we keep — Notes'],
      ['docs.example', 'Planning & logistics'],
      ['cards.example', 'Postcard from Rome'],
      ['gallery.example', '東京での展示会'],
      ['reviews.example', 'Postal services – Europe'],
      ['wiki.example', 'Field guide'],
    ]
    for (let i = 0; i < n; ++i) {
      const fixture = !mixed || i < 10 || i >= n - 2
      const [host, title] = subjects[(i * 7) % subjects.length]
      const page = fixture
        ? pageFor(d.url + 'page/' + i, 'Postcard ' + i)
        : pageFor('https://' + host + '/reading/' + i, title + ' ' + (i % 321))
      const tab = tabFor(page)
      if (fixture) tab.name = page.title
      else if (i % 3 === 0) tab.name = 'Saved ' + i
      tab.sleeping = true
      data.items[tab.id] = tab
      ids.push(tab.id)
      if (i < n / 2) {
        space.pinned.push(tab.id)
        page.home = { url: page.url, title: page.title }
      } else space.today.push(tab.id)
    }
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    const start = performance.now()
    await d.launch()
    const p = d.page
    await expect(p.locator('.sidebar-row-gap').first()).toBeAttached()
    console.log(
      n,
      mixed ? 'mixed' : 'matching',
      'tabs visible after',
      Math.round(performance.now() - start),
      'ms',
    )
    expect(await p.locator('.side-row').count()).toBeLessThan(110)
    const profiler = process.env.ARC_BENCHMARK_PROFILE ? await p.context().newCDPSession(p) : undefined
    if (profiler) {
      await profiler.send('Profiler.enable')
      await profiler.send('Profiler.setSamplingInterval', { interval: 500 })
    }
    const finish = async (label: string) => {
      if (!profiler) return
      const { profile } = await profiler.send('Profiler.stop')
      await writeFile(test.info().outputPath(label + '.cpuprofile'), JSON.stringify(profile))
    }
    const series: number[][] = []
    for (const i of [1, 3, 7, 3, 1, 7, 3, 1, 7]) {
      if (series.length === 3) await profiler?.send('Profiler.start')
      const row = p.locator('.side-row[data-item="' + ids[i] + '"]')
      const times = process.env.ARC_BENCHMARK_PRESS
        ? await measureAction(row)
        : await row.evaluate(async (el: HTMLElement) => {
            const start = performance.now()
            el.click()
            const commit = performance.now()
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            return [commit - start, performance.now() - start]
          })
      await expect(row).toHaveClass(/current/)
      await d.ready('A postcard from Rome')
      expect(await d.guest('location.href')).toBe(d.url + 'page/' + i)
      series.push(times.map(Math.round))
    }
    await finish('switch')
    console.table(
      series.map(([handler, twoFrames], i) => ({ phase: i < 3 ? 'first' : 'warm', handler, twoFrames })),
    )
    const warm = series
      .slice(3)
      .map((row) => row[0])
      .sort((a, b) => a - b)
    console.log('Warm handler median', (warm[2] + warm[3]) / 2, 'ms')
    await profiler?.send('Profiler.start')
    await p.keyboard.press(mod + '+t')
    const field = p.locator('.command input')
    if (profiler || process.env.ARC_BENCHMARK_QUERIES) {
      for (const q of ['P', 'Po', 'Post', 'Postc', 'Postcard', 'Postcard 2', 'Postcard 29']) {
        const [handler, frames] = await measureAction(field, q)
        console.log('query', q, 'handler', Math.round(handler), 'two frames', Math.round(frames))
      }
    }
    await field.fill('Postcard ' + (n - 2))
    await expect(p.locator('.result.selected')).toContainText('Postcard ' + (n - 2))
    await finish('type')
    await profiler?.detach()
    await field.press('Enter')
    await expect(p.locator('.side-row.current')).toHaveAttribute('data-item', ids[n - 2])
    await expect(p.locator('.side-row.current')).toBeInViewport()
    await d.ready('A postcard from Rome')
    await d.restart()
    await expect(d.page.locator('.side-row.current')).toHaveAttribute('data-item', ids[n - 2])
    expect(Object.keys((await d.snapshot()).items).length).toBe(Object.keys(data.items).length)
  })
