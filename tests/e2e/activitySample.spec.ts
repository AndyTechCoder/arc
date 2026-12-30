import { execFileSync } from 'node:child_process'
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
  const samples = async (phase: string, n: number) => {
    const anim = await d.page.evaluate(() =>
      document
        .getAnimations()
        .map((anim) => [anim.id, (anim as CSSAnimation).animationName, anim.playState]),
    )
    const counts = await d.app.evaluate(async ({ app, webContents }, n) => {
      const wc = webContents.getAllWebContents()
      const shell = wc.find((w) => w.getType() === 'window' && w.getURL().startsWith('file:'))
      const pids = wc.map((w) => [w.getOSProcessId(), w.getType(), w === shell])
      const stats = () =>
        app
          .getAppMetrics()
          .map((m) => ({
            pid: m.pid,
            kind: m.type,
            cpu: m.cpu.cumulativeCPUUsage,
            percent: m.cpu.percentCPUUsage,
            wakeups: m.cpu.idleWakeupsPerSecond,
          }))
      const frames = [stats()]
      let deltas = [performance.now()]
      for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        frames.push(stats())
        deltas.push(performance.now())
      }
      return {
        pids,
        stat: frames.at(-1)!.map((m) => [
          m.pid,
          m.kind,
          ...frames.slice(1).map((snapshot, i) => {
            const before = frames[i].find((t) => t.pid === m.pid)?.cpu
            const after = snapshot.find((t) => t.pid === m.pid)
            return [
              after?.cpu !== undefined && before !== undefined
                ? Math.round(((after.cpu - before) * 1e7) / (deltas[i + 1] - deltas[i])) / 100
                : Math.round((after?.percent ?? 0) * 100) / 100,
              Math.round(after?.wakeups ?? 0),
            ]
          }),
        ]),
      }
    }, n)
    console.log('IDLE_' + phase + ' ' + JSON.stringify({ anim, ...counts }))
  }
  await samples('ACTIVE', 5)
  await d.page.getByRole('button', { name: 'Edit URL' }).click()
  const input = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  const url = 'https://chat.labnotes.org/some/path?q=one+two'
  if (process.platform === 'darwin') {
    const program = join(d.profile, 'motion')
    try {
      execFileSync(
        '/usr/bin/xcrun',
        ['clang', '-x', 'objective-c', '-fobjc-arc', '-framework', 'AppKit', '-o', program, '-'],
        {
          input:
            '#import <AppKit/AppKit.h>\nint main(int argc, const char *argv[]) {\n  @autoreleasepool {\n    if(argc!=2) return 1;\n    [NSApplication sharedApplication];\n    NSString *s = [NSString stringWithUTF8String:argv[1]];\n    NSTextView *v = [[NSTextView alloc] initWithFrame:NSMakeRect(0,0,800,30)];\n    [v setString:s];\n    [v setSelectedRange:NSMakeRange(0,0)];\n    printf("stops");\n    for(int i=0;i<32;i++){\n      [v moveWordRight:nil];\n      printf(" %lu",(unsigned long)v.selectedRange.location);\n      if(v.selectedRange.location>=s.length) break;\n    }\n    printf(" left");\n    for(int i=0;i<32;i++){\n      [v moveWordLeft:nil];\n      printf(" %lu",(unsigned long)v.selectedRange.location);\n      if(v.selectedRange.location==0) break;\n    }\n    printf("\\n");\n  }\n  return 0;\n}',
        },
      )
      console.log('IDLE_COCOA ' + execFileSync(program, [url], { encoding: 'utf8' }))
    } catch (error) {
      console.log('IDLE_COCOA failed', String(error).slice(-180))
    }
  }
  await input.fill(url)
  const key = process.platform === 'darwin' ? 'Alt' : 'Control'
  await input.evaluate((e: HTMLInputElement) => e.setSelectionRange(0, 0))
  const stops = []
  for (let i = 0; i < 28; i++) {
    await input.press(key + '+ArrowRight')
    const caret = await input.evaluate((e: HTMLInputElement) => e.selectionStart)
    stops.push(caret)
    if (caret === url.length) break
  }
  const left = []
  for (let i = 0; i < 28; i++) {
    await input.press(key + '+ArrowLeft')
    const caret = await input.evaluate((e: HTMLInputElement) => e.selectionStart)
    left.push(caret)
    if (caret === 0) break
  }
  console.log('IDLE_WORDS', JSON.stringify({ url, stops, left }))
  await input.press('Escape')
  const h = await d.app.browserWindow(d.page)
  await h.evaluate((w) => w.minimize())
  await samples('HIDDEN', 6)
  await h.evaluate((w) => w.restore())
  await h.dispose()
})
