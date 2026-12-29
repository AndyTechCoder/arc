import { test, expect } from './browser'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { movieFixture } from './movieFixture'
test('a Finder movie plays at a selected speed and hides its controls while idle', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Trail.webm')
  await writeFile(path, Buffer.from(await movieFixture(d.page, 620, 4)))
  const main = d.page
  const little = () => d.app.windows().find((w) => w !== main && w.url() === main.url())
  await d.app.evaluate(({ app }, path) => app.emit('open-file', { preventDefault() {} }, path), path)
  await expect.poll(() => !!little()).toBe(true)
  d.page = little()!
  await expect
    .poll(() => d.guest('document.querySelector("video")?.videoWidth').catch(() => 0))
    .toBe(640)
  await d.guest('const v=document.querySelector("video");v.loop=true;v.muted=true;v.pause();true')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
  // Chromium owns this closed shadow tree. Locate the built-in controls on
  // the test movie, then send normal pointer input in guest coordinates.
  type Element = {
    nodeId: number
    backendNodeId: number
    attributes?: string[]
    shadowRoots?: Element[]
    children?: Element[]
  }
  type Control = 'more' | 'speeds' | 'faster' | 'play' | 'hidden'
  const control = (which: Control) =>
    d.app.evaluate(
      async ({ webContents }, { id, which }) => {
        const wc = webContents.fromId(id)!
        const api = wc.debugger
        if (!api.isAttached()) api.attach('1.3')
        const { root } = await api.sendCommand('DOM.getDocument', { depth: -1, pierce: true })
        const nodes: Element[] = []
        function walk(node: Element) {
          nodes.push(node)
          node.children?.forEach(walk)
          node.shadowRoots?.forEach(walk)
        }
        walk(root)
        const has = (node: Element, value: string) => node.attributes?.includes(value)
        const target = nodes.find((node) => {
          switch (which) {
            case 'more':
              return has(node, '-internal-media-controls-overflow-button')
            case 'play':
              return has(node, '-webkit-media-controls-play-button')
            case 'speeds':
              return node.children?.some((child) =>
                has(child, '-internal-media-controls-playback-speed-button'),
              )
            case 'faster':
              return (
                has(node, '-internal-media-controls-playback-speed-list-item') &&
                (has(node, '1.5') || has(node, '1,5'))
              )
            case 'hidden':
              return has(node, '-webkit-media-controls-panel')
          }
        })
        if (!target) return false
        if (which === 'hidden')
          return (
            has(target, 'transparent') &&
            !!target.attributes?.some((item) => item.includes('display: none'))
          )
        const nodeId = target.nodeId
        const box = async () => {
          const {
            model: { border },
          } = await api.sendCommand('DOM.getBoxModel', { nodeId })
          return {
            x: Math.floor((border[0] + border[4]) / 2),
            y: Math.floor((border[1] + border[5]) / 2),
          }
        }
        try {
          // The overflow panel slides in. Wait for its row to stop moving.
          await api.sendCommand('DOM.scrollIntoViewIfNeeded', { nodeId })
          const start = await box()
          await wc.executeJavaScript(
            'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))',
          )
          const at = await box()
          if (start.x !== at.x || start.y !== at.y) return false
          // On a busy compositor the panel may be stationary while its
          // old layer still receives the hit. Require the actual row or
          // one of its children before sending a single user click.
          const { backendNodeId } = await api.sendCommand('DOM.getNodeForLocation', {
            ...at,
            includeUserAgentShadowDOM: true,
          })
          const containsHit = (node: Element): boolean =>
            node.backendNodeId === backendNodeId ||
            !!node.children?.some(containsHit) ||
            !!node.shadowRoots?.some(containsHit)
          if (!containsHit(target)) return false
          wc.focus()
          wc.sendInputEvent({ type: 'mouseMove', ...at })
          wc.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 })
          wc.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 })
          return true
        } catch {
          return false
        }
      },
      { id, which },
    )
  for (const key of ['more', 'speeds', 'faster'] as const) {
    await expect.poll(() => control(key), { message: 'Find ' + key + ' in the video player' }).toBe(true)
  }
  await expect.poll(() => d.guest('document.querySelector("video")?.playbackRate')).toBe(1.5)
  await expect.poll(() => control('play')).toBe(true)
  await expect.poll(() => d.guest('document.querySelector("video")?.paused')).toBe(false)
  const move = (x: number, y: number) =>
    d.app.evaluate(
      ({ webContents }, { id, x, y }) =>
        webContents.fromId(id)!.sendInputEvent({ type: 'mouseMove', x, y }),
      { id, x, y },
    )
  await move(3, 3)
  await expect.poll(() => control('hidden')).toBe(true)
  // Follow actual playback across a loop. The timeline should stay hidden
  // until the pointer returns, even when the movie seeks back to zero.
  let previous = Infinity
  let looped = false
  for (let n = 0; n < 28; n++) {
    const current = await d.guest<number>(
      'new Promise(done=>{const v=document.querySelector("video");v.addEventListener("timeupdate",()=>done(v.currentTime),{once:true})})',
    )
    if (n > 0 && current < previous) looped = true
    previous = current
    expect(await control('hidden')).toBe(true)
    if (looped && current > 0.5) break
  }
  expect(looped).toBe(true)
  await d.snap(info.outputPath('movie-controls-hidden.png'))
  const { x, y } = await d.guest<{ x: number; y: number }>(
    '({x:Math.floor(innerWidth/2),y:Math.floor(innerHeight/2)})',
  )
  await move(x, y)
  await expect.poll(() => control('hidden')).toBe(false)
  await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.debugger.detach(), id)
})
