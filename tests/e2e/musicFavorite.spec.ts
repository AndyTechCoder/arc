import { expect, test, type Desktop } from './browser'
import { wave } from './sound'
import { laptop } from './laptop'

const site = 'https://music.youtube.com/watch?v=test'
const play = "document.querySelector('audio').play().then(()=>true)"

async function prepare(d: Desktop) {
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(
    ({ session }, { profile, audio }) => {
      const ses = session.fromPartition('persist:arc-' + profile)
      ses.protocol.handle(
        'https',
        () =>
          new Response(
            '<!doctype html><meta charset="utf-8"><title>Music test</title><body><audio controls loop src="data:audio/wav;base64,' +
              audio +
              '"></audio>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
    },
    { profile: id, audio: wave(3).toString('base64') },
  )
}
async function command(d: Desktop, id: string) {
  await d.page.evaluate((id) => window.arc.request('command', { id }), id)
}

test('a playing music Favorite keeps the notes through tab mute and removes them on pause', async ({
  desktop: d,
}, info) => {
  const power = await laptop(d)
  await prepare(d)
  const p = d.page
  await d.open(site)
  await d.ready('Music test')
  await command(d, 'favorite')
  const tile = p.locator('.favorite')
  const notes = tile.locator('.music-particles')
  await expect(tile).toHaveClass(/current/)
  await expect(notes).toHaveCount(0)
  await d.guest(play)
  await expect(notes).toBeVisible()
  await expect(tile.locator('.fav-sound')).toHaveCount(0)
  await command(d, 'mute')
  await expect
    .poll(() =>
      d.app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getTitle() === 'Music test')
          ?.isAudioMuted(),
      ),
    )
    .toBe(true)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(notes).toBeVisible()
  const frame = (await tile.boundingBox())!
  const emitter = (await notes.boundingBox())!
  expect(emitter.x + emitter.width / 2).toBe(frame.x + frame.width / 2)
  expect(emitter.y + emitter.height / 2).toBe(frame.y + frame.height / 2 - 8)
  const top = (await p.locator('.space-deck').first().boundingBox())!.y
  expect(frame.y - top).toBe(8)
  await expect
    .poll(() =>
      notes.evaluate((element) => {
        const active = element
          .getAnimations({ subtree: true })
          .filter(
            (animation) =>
              animation.playState === 'running' &&
              animation.effect instanceof KeyframeEffect &&
              animation.effect.getTiming().duration === 2000,
          )
        return Array.from(
          new Set(
            active.map(
              (animation) => ((animation.effect as KeyframeEffect).target as HTMLElement).dataset.note,
            ),
          ),
        ).sort()
      }),
    )
    .toEqual(['pair', 'single'])
  await d.snap(info.outputPath('music-muted.png'))
  await power(0.15)
  await expect(notes).toHaveCount(0)
  await expect(tile.locator('.fav-sound')).toBeVisible()
  await power(0.6, true)
  await expect(notes).toBeVisible()
  await expect(tile.locator('.fav-sound')).toHaveCount(0)
  await d.guest("document.querySelector('audio').pause()")
  await expect(notes).toHaveCount(0, { timeout: 1250 })
  await d.guest(play)
  await expect(notes).toBeVisible()
  await command(d, 'mute')
  await expect(notes).toBeVisible()
  await d.guest("document.querySelector('audio').pause()")
  await expect(notes).toHaveCount(0, { timeout: 1250 })
})

test('a split Favorite keeps the music of an unfocused pane and a regular site uses the speaker', async ({
  desktop: d,
}) => {
  await d.skip()
  await prepare(d)
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await command(d, 'favorite')
  const tile = d.page.locator('.favorite')
  await d.guest(play)
  await expect(tile.locator('.fav-sound')).toBeVisible()
  await expect(tile.locator('.music-particles')).toHaveCount(0)
  await d.guest("document.querySelector('audio').pause()")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(site)
  await d.ready('Music test')
  await command(d, 'favorite')
  const panes = tile.locator('.favorite-panes button')
  await expect(panes).toHaveCount(2)
  await d.guest(play)
  await expect(tile.locator('.music-particles')).toBeVisible()
  await panes.first().click()
  await d.ready('Night Train')
  await expect(tile.locator('.music-particles')).toBeVisible()
  await panes.last().click()
  await d.ready('Music test')
  await d.guest("document.querySelector('audio').pause()")
  await expect(tile.locator('.music-particles')).toHaveCount(0, { timeout: 1250 })
})

test('a split speaker mutes the playing pane and keeps the other pane focused, including after rename', async ({
  desktop: d,
}) => {
  await d.skip()
  await prepare(d)
  const p = d.page
  await d.open(site)
  await d.ready('Music test')
  await d.guest(play)
  const row = p.locator('.side-row.current')
  await expect(row.locator('.tab-speaker')).toBeVisible()
  await command(d, 'splitRight')
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  const pane = row.locator('.pane-chip').first()
  await expect(pane).not.toHaveClass(/active/)
  const sound = pane.locator('.tab-speaker')
  await expect(sound).toHaveAccessibleName('Mute Tab')
  await sound.click()
  await expect(sound).toHaveAccessibleName('Unmute Tab')
  await expect(pane).not.toHaveClass(/active/)
  const muted = () =>
    d.app.evaluate(({ webContents }) =>
      Object.fromEntries(
        webContents
          .getAllWebContents()
          .filter(
            (w) =>
              ['Music test', 'Hotel de Russie'].includes(w.getTitle()) && w.getURL().startsWith('http'),
          )
          .map((w) => [w.getTitle(), w.isAudioMuted()]),
      ),
    )
  await expect.poll(muted).toEqual({ 'Music test': true, 'Hotel de Russie': false })
  await command(d, 'rename')
  const field = row.getByRole('textbox')
  await field.fill('Working music')
  await field.press('Enter')
  await expect(row.locator('.pane-chip')).toHaveCount(0)
  const named = row.locator('.tab-speaker')
  await expect(named).toHaveAccessibleDescription('Music test')
  await named.click()
  await expect.poll(muted).toEqual({ 'Music test': false, 'Hotel de Russie': false })
  await d.ready('Hotel de Russie')
})

test('split audio and archive buttons have separate 24 pt targets at every sidebar width', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.open(site)
  await d.ready('Music test')
  await d.guest(play)
  const row = p.locator('.today .side-row.current')
  await expect(row.locator('.tab-speaker')).toBeVisible()
  await command(d, 'splitRight')
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  const first = row.locator('.pane-chip').first()
  const speaker = first.locator('.tab-speaker')
  const close = first.locator('.pane-archive')
  for (const count of [2, 3, 4]) {
    if (count > 2) {
      await d.guestClick(count === 3 ? '#link' : '#new', ['alt'])
      await d.ready(count === 3 ? 'Italian Gardens' : 'Around Rome')
    }
    await expect(row.locator('.pane-chip')).toHaveCount(count)
    await row.hover({ position: { x: 8, y: 12 } })
    await expect(close).toBeVisible()
    await expect(speaker).toBeVisible()
    const result = await row.evaluate((row) => {
      const first = row.querySelector('.pane-chip')!
      const speaker = first.querySelector('.tab-speaker')!
      const close = first.querySelector('.pane-archive')!
      const errors = []
      const previous = row.style.width
      try {
        for (let width = 164; width <= 500; width++) {
          row.style.width = width - 16 + 'px'
          const r = first.getBoundingClientRect()
          const a = speaker.getBoundingClientRect()
          const b = close.getBoundingClientRect()
          const style = getComputedStyle(speaker)
          const visible = style.visibility === 'visible' && style.opacity !== '0'
          const inset =
            r.width >= 48 && r.width < 52
              ? Math.floor((r.width / 2 - 24) * devicePixelRatio) / devicePixelRatio
              : 2
          if (
            b.height !== 24 ||
            b.width !== 24 ||
            b.right !== r.right - inset ||
            visible !== r.width >= 48 ||
            visible !== (style.pointerEvents !== 'none') ||
            (visible && (a.width !== 24 || a.height !== 24 || a.left < r.left || a.right > b.left))
          )
            errors.push([width, r.width, a.left - r.left, a.right - b.left, b.right - r.right])
        }
      } finally {
        row.style.width = previous
      }
      return { missed: errors.length, first: errors[0] }
    })
    expect.soft(result, count + ' panes').toEqual({ missed: 0, first: undefined })
  }
  await expect(speaker).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('split-speaker-four.png'))
  await speaker.click()
  await expect(speaker).toHaveAccessibleName('Unmute Tab')
  await expect(first).not.toHaveClass(/active/)
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (let i = 0; i < 7; i++) await handle.press('Shift+ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  await first.hover()
  await expect(close).toBeVisible()
  await expect(speaker).toHaveCSS('pointer-events', 'none')
  await first.focus()
  await p.keyboard.press('Tab')
  await expect(speaker).toBeFocused()
  await expect(speaker).toHaveCSS('opacity', '1')
  await expect(close).not.toBeVisible()
  await d.snap(info.outputPath('split-speaker-narrow.png'))
  await p.keyboard.press('Space')
  await expect(speaker).toHaveAccessibleName('Mute Tab')
  await expect(first).not.toHaveClass(/active/)
  await d.ready('Around Rome')

  await command(d, 'pin')
  const pin = p.locator('.pinned .split-tab.current')
  await pin.hover()
  await expect(pin.locator('.row-close')).toBeVisible()
  const pinnedSound = pin.locator('.tab-speaker')
  await d.snap(info.outputPath('split-speaker-pinned.png'))
  expect(
    await pinnedSound.evaluate((button) => {
      const r = button.getBoundingClientRect()
      const pane = button.closest('.pane-chip')!.getBoundingClientRect()
      return [r.width, r.height, r.left >= pane.left, r.right <= pane.right]
    }),
  ).toEqual([24, 24, true, true])
  await pinnedSound.click()
  await expect(pinnedSound).toHaveAccessibleName('Unmute Tab')
  await d.ready('Around Rome')
})
