import { test, expect, mod } from './browser'
import { createWorkspace, pageFor, tabFor } from '../../src/shared/workspace'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
test('record idle frame activity and native editing stops', async ({ desktop: d }) => {
  test.setTimeout(110_000)
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < 28; i++) {
    const tab = tabFor(pageFor(d.url + 'page/' + i, 'Article ' + i))
    tab.sleeping = true
    data.items[tab.id] = tab
    space.today.push(tab.id)
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.page.mouse.move(840, 396)
  console.log('IDLE_COUNT', (await d.snapshot()).spaces[0].today.length)
  await d.page.getByRole('button', { name: 'Edit URL' }).click()
  const input = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  await input.fill('https://chat.labnotes.org/some/path?q=one+two')
  await input.press('Escape')
  const h = await d.app.browserWindow(d.page)
  const pid = await h.evaluate((w) => w.webContents.getOSProcessId())
  const cdp = await d.page.context().newCDPSession(d.page)
  const trace: any[] = []
  cdp.on('Tracing.dataCollected', (event) => {
    for (const t of event.value) trace.push(t)
  })
  const end = new Promise<void>((resolve) => cdp.on('Tracing.tracingComplete', () => resolve()))
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      includedCategories: [
        'toplevel',
        'blink',
        'blink.user_timing',
        'devtools.timeline',
        'renderer.scheduler',
        'v8',
        'disabled-by-default-v8.gc',
        'cc',
        'scheduler',
      ],
    },
  })
  const before = await d.page.evaluate(() => performance.now())
  await h.evaluate((w) => w.minimize())
  await expect.poll(() => h.evaluate((w) => w.isMinimized()), { timeout: 5000 }).toBe(true)
  console.log('IDLE_MIN', await h.evaluate((w) => [w.isMinimized(), w.isVisible()]))
  const counts = await d.app.evaluate(async ({ app }, pid) => {
    function stats() {
      const m = app.getAppMetrics().find((m) => m.pid === pid)!
      return [performance.now(), m.cpu.cumulativeCPUUsage ?? 0, m.memory.workingSetSize]
    }
    const now = stats()
    let last = now
    const logs = []
    for (let i = 0; i < 36; i++) {
      await new Promise((done) => setTimeout(done, 1000))
      const [time, cpu, size] = stats()
      logs.push([Math.round(time - now[0]), Math.round((cpu - last[1]) * 1000), Math.round(size / 1024)])
      last = [time, cpu, size]
    }
    return logs
  }, pid)
  console.log('IDLE_CPU ' + JSON.stringify(counts))
  await cdp.send('Tracing.end')
  await end
  await cdp.detach()
  await h.evaluate((w) => w.restore())
  await h.dispose()

  const list = trace.filter((t: any) => t.pid === pid)
  const names = new Map(
    list.filter((t: any) => t.name === 'thread_name').map((t: any) => [t.tid, t.args?.name]),
  )
  const main = [...names].find(([, name]) => name === 'CrRendererMain')?.[0]
  const byTime = (a: any, b: any) => ((b.tdur ?? b.dur) || 0) - ((a.tdur ?? a.dur) || 0)
  const longest = list
    .filter((t: any) => t.ph === 'X' && t.dur > 2000)
    .sort(byTime)
    .slice(0, 40)
  const groups = new Map<string, number>()
  for (const t of list) {
    if (t.ph !== 'X') continue
    const name = String(names.get(t.tid) ?? 'other') + ':' + t.name
    groups.set(name, (groups.get(name) || 0) + (t.tdur ?? t.dur ?? 0))
  }
  console.log('IDLE_SUMS ' + JSON.stringify([...groups].sort((a, b) => b[1] - a[1]).slice(0, 32)))
  const t0 = Math.min(
    ...list
      .map((t: any) => t.ts)
      .filter((t: number) => t > 0)
      .slice(0, 1500),
  )
  console.log(
    'IDLE_LONG ' +
      JSON.stringify(
        longest.map((t: any) => [
          names.get(t.tid),
          Math.round((t.ts - t0) / 1000),
          Math.round(t.dur / 1000),
          t.name,
          t.args?.src_func,
        ]),
      ),
  )
  console.log('IDLE_DATA', main, before, trace.length, list.length)
})
