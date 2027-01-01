import { openSiteCard, serveSites } from './siteOrigin'
import { test, expect, type Desktop, primary, mod } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { buildFixture } from './macFixture'
import { nativeCaptureAvailable, windowPixel } from './windowCapture'
import { exitVia } from './pictureExit'
import { movieFixture } from './movieFixture'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createWorkspace } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'

const background = (d: Desktop) => d.page.locator('.page-frame.sleep webview')
const start = (d: Desktop) =>
  d.page.getByRole('button', { name: 'Getting Started', exact: true }).first().click()
async function inPicture(d: Desktop) {
  return background(d).evaluate((el: Electron.WebviewTag) =>
    el.executeJavaScript('!!document.pictureInPictureElement', false),
  )
}
async function playing(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const clip = await readFile(new URL('../fixtures/movies/playing.webm', import.meta.url))
  await d.guest(`(async()=>{
    const video = window.movie = document.createElement('video')
    video.controls = video.loop = true
    video.src = URL.createObjectURL(new Blob([new Uint8Array(${JSON.stringify([...clip])})], {type:'video/webm'}))
    document.body.append(video)
    await video.play()
    return true
  })()`)
  await expect(d.page.locator('.tab-speaker')).toHaveCount(1)
  await expect.poll(() => d.guest('movie.duration')).toBeGreaterThan(5)
}
test('measure video and control presentation during fast ordinary switches', async ({ desktop: d }) => {
  test.setTimeout(150000)
  await playing(d)
  const mac = process.platform === 'darwin'
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((view: Electron.WebviewTag) => view.getWebContentsId())
  await d.guest(
    "window.probe=[];for(const name of ['enterpictureinpicture','leavepictureinpicture'])movie.addEventListener(name,()=>probe.push([name[0],Date.now()]))",
  )
  await d.page.evaluate(() => {
    ;(window as any).pressed = []
    document.addEventListener('pointerdown', () => (window as any).pressed.push(Date.now()), true)
  })
  const perf = await d.app.evaluateHandle(({ webContents, app }, id) => {
    const wc = webContents.fromId(id)!
    const events: [string, number][] = []
    const add = (name: string) => {
      events.push([name, Date.now()])
    }
    const original = wc.executeJavaScriptInIsolatedWorld
    wc.executeJavaScriptInIsolatedWorld = async function (world, code, gesture) {
      const type = world !== 218 ? '' : code[0].code.match(/\.\.\.\["(eligible|leave|return)"/)?.[1]
      if (type) add(type)
      const result = await original.call(this, world, code, gesture)
      if (type) add(type + 'End')
      return result
    }
    app.on('browser-window-created', (event, win) => {
      add('created')
      win.once('ready-to-show', () => add('drawn'))
      const wc = win.webContents
      wc.ipc.once('bench:ready', () => add('paint'))
      const send = wc.send
      wc.send = function (name: string, ...args: unknown[]) {
        if (name === 'arc:picture-state') add('sent')
        return send.call(this, name, ...args)
      }
      win.once('show', () => add('show'))
      win.once('closed', () => add('closed'))
    })
    wc.ipc.on('arc:video-picture-ended', () => add('ended'))
    return events
  }, id)
  const home = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  const panel = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
  for (let i = 0; i < 16; i++) {
    if (mac && i % 2) {
      await expect
        .poll(() => !!panel(), { intervals: [75], message: 'prepare panel for turn ' + i })
        .toBe(true)
      await expect(panel()!.locator('#site')).toHaveText('')
      const before = await d.app.browserWindow(panel()!)
      try {
        const pid = await before.evaluate((w) => w.webContents.getOSProcessId())
        const rss = await d.app.evaluate(
          ({ app }, id) => app.getAppMetrics().find((m) => m.pid === id)?.memory.workingSetSize,
          pid,
        )
        console.log('PREPARED', i, pid, rss,await panel()!.locator('body').getAttribute('data-cost'))
        expect(await before.evaluate((w) => [w.isVisible(), w.isFocused()])).toEqual([false, false])
      } finally {
        await before.dispose()
      }
    }
    await start(d)
    await expect.poll(() => inPicture(d), { intervals: [35] }).toBe(true)
    if (mac) {
      await expect.poll(() => !!panel(), { intervals: [45] }).toBe(true)
      await expect(panel()!.locator('body')).toHaveClass(/native-origin/)
      await expect(panel()!.locator('body')).toHaveAttribute('data-bench', 'paint')
      await expect(panel()!.getByRole('button', { name: 'Pause' })).toBeVisible()
    }
    await home.click()
    await expect
      .poll(() => d.guest('!!document.pictureInPictureElement'), { intervals: [35] })
      .toBe(false)
    if (mac) await expect.poll(() => !!panel(), { intervals: [45] }).toBe(false)
  }
  const events = [...(await perf.jsonValue()), ...((await d.guest('probe')) as [string, number][])]
  const times = await d.page.evaluate(() => (window as any).pressed as number[])
  const columns = [
    'eligible',
    'eligibleEnd',
    'leave',
    'e',
    'leaveEnd',
    'created',
    'drawn',
    'sent',
    'paint',
    'return',
    'l',
    'ended',
    'closed',
  ]
  console.log('PIPSTEPS', columns)
  const matrix = []
  for (let i = 0; i < times.length; i += 2) {
    const turn = events.filter(([, t]) => t >= times[i] && t < (times[i + 2] ?? Infinity))
    const durations = columns.map((col, z) => {
      const t = turn.find(([k]) => k === col)?.[1]
      if (!t) return -1
      return t - times[i + (z >= 9 ? 1 : 0)]
    })
    matrix.push(durations)
  }
  console.log('TIMINGS', JSON.stringify(matrix))
})

test('standby Picture in Picture controls are empty and close on pause, mute and navigation', async ({
  desktop: d,
}) => {
  const panel = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
  await playing(d)
  const ready = async () => {
    await expect.poll(() => !!panel()).toBe(true)
    const controls = panel()!
    await expect(controls.locator('#site')).toHaveText('')
    const win = await d.app.browserWindow(controls)
    try {
      expect(await win.evaluate((w) => [w.isVisible(), w.isFocused()])).toEqual([false, false])
    } finally {
      await win.dispose()
    }
    expect(await d.guest('document.pictureInPictureElement===null')).toBe(true)
    return controls
  }
  const empty = async () => await expect.poll(() => !!panel()).toBe(false)
  await ready()
  await d.guest('movie.pause(); true')
  await empty()
  await d.guest('movie.play().then(()=>true)')
  await ready()
  await d.guest('movie.muted=true')
  await empty()
  await d.guest('movie.muted=false;true')
  await ready()
  await d.guest('location.assign("/next");true')
  await empty()
})
