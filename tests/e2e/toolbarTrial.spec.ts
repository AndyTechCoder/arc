import { test, expect, mod } from './browser'
import { writeFile } from 'node:fs/promises'
test('toolbar optical samples at two display scales', async ({ desktop: d }, info) => {
  test.setTimeout(110_000)
  await d.skip()
  const opening = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const p = await opening
  const session = await p.context().newCDPSession(p)
  await p.getByRole('tab', { name: 'Profiles' }).click()
  await p.mouse.move(50, 630)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(p.locator('.settings-window')).toBeVisible()
  for (const scale of [2, 1]) {
    await session.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 684,
      height: 650,
      deviceScaleFactor: scale,
    })
    for (let page = 0; page < 4; page++) {
      await p.evaluate(
        ({ page, scale }) => {
          const bar = document.querySelector<HTMLElement>('.settings-window > [role="tablist"]')!
          for (const dup of document.querySelectorAll('.trial')) dup.remove()
          for (let i = 0; i < 20; i++) {
            const clone = bar.cloneNode(true) as HTMLElement
            clone.classList.add('trial')
            clone.style.cssText =
              'position:absolute;z-index:1900;pointer-events:none;top:' +
              i * 32 +
              'px;left:0;right:0;background:#fff;clip-path:inset(0 0 24px)'
            const sample = page * 20 + i
            const blur = [
              0, 0.27, 0.34, 0.36, 0.38, 0.4, 0.42, 0.45, 0.47, 0.49, 0.5, 0.53, 0.55, 0.58, 0.6, 0.63,
              0.66, 0.7, 0.8, 0.9,
            ][i]
            const glyph = (name: string) =>
              clone.querySelector<HTMLElement>('#pref-' + name + ' .settings-glyph')!
            const max = glyph('Max')
            max.style.filter = 'blur(' + blur + 'px)'
            max.style.transform =
              'translateY(' + ([-0.67, -0.5, -0.625, -0.75][page] + (scale === 1 ? 0.67 : 0)) + 'px)'
            const app = glyph('Icon')
            app.style.filter = 'blur(' + blur + 'px)'
            app.style.transform = 'translateX(' + [0, 0.05, 0.1, 0.15][page] + 'px)'
            const user = glyph('Account')
            user.querySelector('rect')?.setAttribute('stroke-width', String(1.65 + 0.01 * i))
            const links = glyph('Links')
            links.querySelector('g')?.setAttribute('stroke-width', String(1.68 + 0.01 * i))
            if (scale === 1) {
              const offset = (i - 10) / 20
              const left = [-0.15, 0, 0.15, 0.3][page]
              max.style.transform = 'translateY(' + (-0.5 + offset) + 'px)'
              max.style.filter = 'none'
              glyph('Account').style.transform = 'translateX(' + (-0.4 + offset) + 'px)'
              glyph('Account')
                .querySelector('rect')!
                .setAttribute('stroke-width', String([1.7, 1.72, 1.75, 1.78][page]))
              app.style.transform = 'translateX(' + (-0.45 + offset) + 'px)'
              app.style.filter = 'blur(' + [0, 0.25, 0.5, 0.75][page] + 'px)'
              for (const [name, dx, dy] of [
                ['Profiles', 0.18, -1],
                ['Links', -0.08, -1.1],
                ['Shortcuts', 0.14, -1],
                ['Advanced', -0.55, 0.315],
                ['General', 0.08, 0.2],
              ] as const) {
                const svg = glyph(name).querySelector('svg')
                if (svg) svg.style.transform = 'translate(' + (dx + offset) + 'px,' + (dy + left) + 'px)'
              }
              links.querySelector('g')?.setAttribute('stroke-width', '1.77')
            }
            if (scale === 2) {
              max.style.filter = 'blur(' + blur + 'px)'
              max.style.transform = 'translateY(' + [-0.5, -0.625, -0.7, -0.75][page] + 'px)'
              app.style.transform = 'none'
              app
                .querySelector('g')
                ?.setAttribute('stroke-width', String([1.44, 1.47, 1.49, 1.51][page]))
            }
            const symbol = (name: string) =>
              glyph(name).querySelector<HTMLElement>('[data-system-symbol]')
            for (const [name, dx, dy, sx, sy] of [
              ['General', -0.35, 0, 1.016, 1],
              ['Profiles', 0.3, -0.09, 0.972, 0.965],
              ['Links', -0.23, 0.08, 0.967, 0.962],
              ['Shortcuts', -0.28, -0.055, 0.98, 0.958],
              ['Advanced', -0.37, 0.19, 1.012, 0.977],
            ] as const) {
              const icon = symbol(name)
              if (!icon) continue
              const x = dx,
                y = dy
              const rx = parseFloat(icon.style.width),
                ry = parseFloat(icon.style.height)
              if (scale === 2 && page === 1) {
                icon.style.minWidth = '24px'
                icon.style.minHeight = '24px'
              }
              const k = scale === 2 ? 0.65 : 1.1
              const a = ((sample % 5) - 2) * 0.12 * k,
                b = ((Math.floor(sample / 5) % 4) - 2) * 0.155 * k
              const w = scale === 1 || page === 1 ? rx / 24 : 1,
                h = scale === 1 || page === 1 ? ry / 24 : 1
              const zx = sx * w * (page === 0 || page === 1 ? 1 : page === 2 ? 0.985 : 1.013)
              const zy = sy * h * (page === 0 || page === 1 ? 1 : page === 2 ? 0.985 : 1.013)
              icon.style.transform =
                'translate3d(' + (x + a) + 'px,' + (y + b) + 'px,0) scale(' + zx + ',' + zy + ')'
            }
            bar.parentElement!.appendChild(clone)
          }
        },
        { page, scale },
      )
      await p.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      )
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 684, height: 640, scale: 1 },
      })
      await writeFile(
        info.outputPath('optics-' + scale + 'x-' + page + '.png'),
        Buffer.from(data, 'base64'),
      )
    }
  }
  await session.detach()
})
import { createWorkspace, uid } from '../../src/shared/workspace'
import { join } from 'node:path'
import { primary } from './browser'
test('Background link notice metrics', async ({desktop: d},info)=>{
  const data = createWorkspace()
  data.onboarded = true
  const [personal,work]=data.spaces
  personal.name='Test'
  work.name='Personal'
  data.settings.routes = [{ id:uid(),match:'equals',pattern:d.url+'next',target: work.id }]
  await d.shutdown()
  await writeFile(join(d.profile,'Sidebar.json'),JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const note=d.page.locator('.toast')
  await d.guestClick('#link',[primary])
  await expect(note).toHaveText('New Tab Created in Personal')
  await d.snap(info.outputPath('detail-notice.png'))
  console.log('Background note dimensions', JSON.stringify(await note.evaluate(el=>{
    const n=el.querySelector('span')!,style=getComputedStyle(n)
    return {box:el.getBoundingClientRect().toJSON(),ink:n.getBoundingClientRect().toJSON(),font:style.font,letterSpacing:style.letterSpacing}
  })))
})
