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
import { writeFile } from 'node:fs/promises'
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
async function film(
  d: Desktop,
  mode?: 'allowed' | 'denied' | 'secure',
  shadow?: 'open' | 'closed',
  address?: string,
) {
  await d.skip()
  const embedded = mode === 'secure' ? undefined : mode
  await d.open(mode === 'secure' ? await serveSites(d, address) : d.url)
  await d.ready('Hotel de Russie')
  await d.guest(`(async()=>{
    let doc=document
    if (${!!embedded}) {
      for (let depth=0;depth<2;depth++) {
        const frame=doc.createElement('iframe')
        frame.srcdoc='<body></body>'
        if (depth && ${embedded === 'denied'}) frame.allow="picture-in-picture 'none'"
        await new Promise(resolve=>{ frame.onload=resolve;doc.body.append(frame) })
        doc=frame.contentDocument
      }
    }
    const c=doc.createElement('canvas')
    c.width=300;c.height=166
    const context=c.getContext('2d')
    context.fillStyle='#7dabc9'
    window.tint = color => { context.fillStyle = color }
    const film=doc.createElement('video')
    window.movie=film
    film.muted=true
    film.controls=true
    film.srcObject=c.captureStream(10)
    if (${!!shadow}) {
      const host=window.shadowHost=doc.createElement('section')
      const inner=doc.createElement('div')
      doc.body.append(host)
      host.attachShadow({mode:'${shadow}'}).append(inner)
      inner.attachShadow({mode:'open'}).append(film)
    } else doc.body.appendChild(film)
    setInterval(()=>context.fillRect(0,0,300,166),95)
    await film.play()
    return true
  })()`)
  await expect.poll(() => d.guest('window.movie.videoWidth')).toBe(300)
}

test('measure video and control presentation during fast ordinary switches', async ({ desktop: d }) => {
  test.setTimeout(150000)
  await film(d)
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
      win.once('show', () => add('show'))
      win.once('closed', () => add('closed'))
    })
    wc.ipc.on('arc:video-picture-ended', () => add('ended'))
    return events
  }, id)
  const home = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  const panel = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
  for (let i = 0; i < 8; i++) {
    await start(d)
    await expect.poll(() => inPicture(d), { intervals: [35] }).toBe(true)
    if (mac) {
      await expect.poll(() => !!panel(), { intervals: [45] }).toBe(true)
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
    'show',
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
      return t - times[i + (z >= 8 ? 1 : 0)]
    })
    matrix.push(durations)
  }
  console.log('TIMINGS', JSON.stringify(matrix))
})
