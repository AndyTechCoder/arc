import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from './browser'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'

for (const dark of [true, false]) {
  const mode = dark ? 'dark' : 'light'
  test(
    'selected Favorites borrow their rim from the home artwork in ' + mode + ' Spaces',
    async ({ desktop: d }, info) => {
      const data = createWorkspace()
      data.onboarded = true
      data.settings.appearance = mode
      data.settings.devLocalhost = false
      data.settings.sidebarWidth = 228
      const space = data.spaces[0]
      space.theme = {
        ...emptyTheme,
        appearance: mode,
        colors: [dark ? '#1b1b1b' : '#e0e0e0'],
        intensity: 1,
        grain: 0,
      }
      const names = dark
        ? [
            'www.youtube.com',
            'mail.google.com',
            'claude.ai',
            'github.com',
            'www.youtube.com.test',
            'www.youtube.com',
            'paint.example',
          ]
        : ['open.spotify.com', 'github.com']
      const painted = await d.page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 32
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#194afa'
        ctx.fillRect(0, 0, 16, 32)
        ctx.fillStyle = '#fd4e0b'
        ctx.fillRect(16, 0, 16, 32)
        return canvas.toDataURL()
      })
      const ids = names.map((name, i) => {
        const tab = openTab(
          data,
          'https://' + name + '/' + i,
          { spaceId: space.id, zone: 'favorites' },
          name,
          false,
        )
        tab.sleeping = true
        if (i === 5) tab.icon = 'symbol:star'
        if (i === 6) {
          const page = tab.pages[0]
          page.favicon = painted
          if (page.home) page.home.favicon = painted
        }
        return tab.id
      })
      openTab(data, d.url, { spaceId: space.id, zone: 'today' })
      await d.shutdown()
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
      await d.ready('Hotel de Russie')
      const p = d.page
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await d.app.evaluate(({ session }, id) => {
        session
          .fromPartition('persist:arc-' + id)
          .protocol.handle(
            'https',
            (req) =>
              new Response(
                '<!doctype html><title>' + new URL(req.url).hostname + '</title><h1>Mailbox</h1>',
                { headers: { 'Content-Type': 'text/html' } },
              ),
          )
      }, space.profileId)
      const colors = []
      for (const [i, id] of ids.entries()) {
        const tile = p.locator('.favorite[data-item="' + id + '"]')
        await expect(tile).toHaveCSS('corner-top-left-shape', 'superellipse(1.545)')
        await tile.click()
        await p.mouse.move(620, 300)
        await d.ready(names[i])
        await expect(tile).toHaveClass(/current/)
        await expect(tile.locator('.favorite-selection')).toHaveCSS('opacity', '1')
        if (i)
          await expect(
            p.locator('.favorite[data-item="' + ids[i - 1] + '"] .favorite-selection'),
          ).toHaveCSS('opacity', '0')
        const path = info.outputPath(mode + '-' + i + '.png')
        await d.snap(path)
        const b = (await tile.boundingBox())!
        const w = await p.evaluate(() => innerWidth)
        const pixels = await d.app.evaluate(
          ({ nativeImage }, { path, b, w }) => {
            const png = nativeImage.createFromPath(path)
            const { width } = png.getSize()
            const scale = width / w
            const buf = png.toBitmap()
            function sample(x: number, y: number) {
              const i = 4 * (width * Math.floor((b.y + y) * scale) + Math.floor((b.x + x) * scale))
              return [buf[i + 2], buf[i + 1], buf[i]]
            }
            return {
              scale,
              curve: [sample(8, 0), sample(7, 1), sample(3, 3), sample(4, 3), sample(0, 12)].map(
                (rgb) => rgb[0],
              ),
              inside: [sample(5, 4), sample(8, 2.5), sample(7, 3), sample(10, 2)].map(
                (rgb) => rgb[0],
              ),
              base: sample(b.width / 2, -4),
              above: sample(b.width / 2, -0.5),
              below: sample(b.width / 2, b.height + 0.25),
              tail: sample(b.width / 2, b.height + 3.25),
              fill: sample(8, b.height / 2),
              rim: sample(1, b.height / 2),
              right: sample(b.width - 1, b.height / 2),
              top: sample(b.width / 2, 1),
            }
          },
          { path, b, w },
        )
        colors.push(pixels)
      }
      function close(actual: number[], reference: number[], tolerance = 5) {
        for (let i = 0; i < 3; i++)
          expect(Math.abs(actual[i] - reference[i]), actual + ' vs ' + reference).toBeLessThanOrEqual(
            tolerance,
          )
      }
      if (dark) {
        const [video, mail, claude, git, other, star, custom] = colors
        close(video.base, [27, 27, 27])
        // The red edge is nearly opaque. Compare fractional coverage
        // against the upper-left of the Mac 47 pt sample, including the
        // places where a circular corner and a continuous one disagree.
        const coverage = video.scale === 2 ? [0, 200, 0, 241, 176] : [93, 230, 124, 252, 216]
        const ink = coverage.map((alpha) =>
          Math.round(video.base[0] + ((video.rim[0] - video.base[0]) * alpha) / 255),
        )
        expect(video.scale === 1 || video.scale === 2).toBe(true)
        for (const [index, value] of video.curve.entries())
          expect(Math.abs(value - ink[index]), 'Favorite edge sample ' + index).toBeLessThanOrEqual(12)
        // A 2 pt stroke on the 12 pt tile leaves a 10 pt continuous
        // inside corner. Sample between the red rim and the darker fill.
        close(video.inside, video.scale === 2 ? [244, 213, 202, 217] : [199, 222, 178, 185], 8)
        close(video.fill, [154, 128, 129])
        close(video.rim, [255, 106, 108], 8)
        close(video.top, [255, 123, 125], 8)
        close(mail.fill, [145, 127, 134])
        close(mail.top, [186, 119, 110])
        expect(mail.right[1] - mail.rim[1]).toBeGreaterThan(10)
        expect(mail.rim[2] - mail.right[2]).toBeGreaterThan(24)
        close(claude.fill, [145, 129, 124])
        close(claude.rim, [183, 132, 116])
        await expect(p.locator('.favorite [data-tray-icon="claude"]')).toHaveCount(1)
        close(git.fill, [136, 136, 136])
        close(git.rim, [199, 199, 199])
        for (const neutral of [other, star]) {
          close(neutral.rim, git.rim)
          close(neutral.fill, git.fill)
        }
        expect(custom.rim[2] - custom.rim[0]).toBeGreaterThan(75)
        expect(custom.right[0] - custom.right[2]).toBeGreaterThan(80)
      } else {
        const [spotify, git] = colors
        close(spotify.fill, [243, 243, 243])
        close(spotify.rim, [144, 234, 166])
        close(git.rim, [203, 203, 203])
        // The soft shadow in the Arc capture is stronger below the tile.
        for (const tile of [spotify, git]) {
          const base = tile.base[0]
          expect(base - tile.above[0]).toBeGreaterThanOrEqual(2)
          expect(base - tile.below[0]).toBeGreaterThanOrEqual(10)
          expect(base - tile.below[0]).toBeLessThanOrEqual(19)
          expect(tile.below[0]).toBeLessThan(tile.above[0])
          expect(base - tile.tail[0]).toBeLessThanOrEqual(5)
        }
      }
    },
  )
}
