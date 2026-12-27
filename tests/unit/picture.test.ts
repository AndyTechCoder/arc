import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  automaticPicture,
  changeAutomaticPicture,
  fitVideo,
  onScreen,
  placeVideo,
  pinchVideo,
  videoLaunch,
  restoreVideo,
  resizeVideo,
  zoomVideo,
  scrub,
  scrubFactor,
  throwVideo,
  validVideoAction,
} from '../../src/shared/picture'
const main = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 33, width: 1728, height: 1084 },
}
const side = {
  bounds: { x: -1440, y: -100, width: 1440, height: 900 },
  workArea: { x: -1440, y: -75, width: 1440, height: 835 },
}
const wide = 16 / 9
test('a floating video keeps its aspect and starts 10 points inside the usable upper right corner', () => {
  assert.deepEqual(placeVideo(main, wide, 120), { x: 1494, y: 43, width: 224, height: 126 })
  assert.deepEqual(placeVideo(main, wide, 782), { x: 936, y: 43, width: 782, height: 440 })
  assert.deepEqual(fitVideo(main, wide, 1900), { width: 1066, height: 600 })
  assert.deepEqual(placeVideo(side, wide, 640), { x: -650, y: -65, width: 640, height: 360 })
  const portrait = placeVideo(main, 9 / 16, 940)
  assert.ok(portrait.height <= main.workArea.height - 20)
  assert.ok(Math.abs(portrait.width / portrait.height - 9 / 16) < 0.001)
})
test('Command-wheel keeps the point under the cursor and respects the inset on a secondary display', () => {
  const box = { x: 612, y: 270, width: 400, height: 225 }
  const anchor = { x: 0.25, y: 0.8 }
  const next = zoomVideo(main, wide, box, anchor, -100)
  assert.deepEqual(next.frame, { x: 592, y: 234, width: 480, height: 270 })
  assert.deepEqual(zoomVideo(main, wide, next.frame, anchor, 100).frame, box)
  const corner = placeVideo(side, wide, 640)
  const limit = zoomVideo(side, wide, corner, anchor, -50000)
  assert.deepEqual(limit.frame, placeVideo(side, wide, 10000))
  assert.equal(limit.remainder, 0)
  assert.ok(zoomVideo(side, wide, limit.frame, anchor, 10).frame.width < limit.frame.width)
})

test('tiny Command-wheel steps accumulate without building up against the window size limit', () => {
  let frame = placeVideo(main, wide, 224)
  let remainder = 0
  const anchor = { x: 1, y: 0 }
  for (let i = 0; i < 10; i++) {
    const next = zoomVideo(main, wide, frame, anchor, -0.5, remainder)
    frame = next.frame
    remainder = next.remainder
  }
  assert.deepEqual(frame, placeVideo(main, wide, 226))
  assert.equal(zoomVideo(main, wide, frame, anchor, 1000, remainder).remainder, 0)
})

test('resizing a corner keeps the opposite corner still and position is constrained after a display change', () => {
  const box = { x: 612, y: 270, width: 400, height: 225 }
  assert.deepEqual(resizeVideo(main, wide, box, 'nw', { x: -160, y: -90 }), {
    x: 452,
    y: 180,
    width: 560,
    height: 315,
  })
  assert.deepEqual(resizeVideo(main, wide, box, 'e', { x: 160, y: -400 }), {
    x: 612,
    y: 225,
    width: 560,
    height: 315,
  })
  assert.deepEqual(onScreen(box, main), box)
  assert.deepEqual(onScreen(box, side), { ...box, x: -410 })
  assert.deepEqual(throwVideo(main, box, { x: 2100, y: -650 }), { ...box, x: 1318, y: 43 })
  assert.deepEqual(throwVideo(main, box, { x: -2100, y: 1800 }), { ...box, x: 10, y: 882 })
})
test('a vertical scrub changes subsequent horizontal speed without jumping the playhead', () => {
  assert.deepEqual(
    [0, 60, 120, 180, 240, 1000].map((h) => scrubFactor(-h)),
    [1, 0.5, 0.25, 0.125, 0.0625, 0.0625],
  )
  const time = scrub(2, 100, 500, 50, 0)
  assert.equal(time, 12)
  assert.equal(scrub(time, 100, 500, 0, -120), time)
  assert.equal(scrub(time, 100, 500, 50, -120), 14.5)
  assert.equal(scrub(time, 100, 500, -1000, -120), 0)
  assert.equal(scrub(time, 100, 500, 1000, 130), 100)
  assert.equal(validVideoAction({ seek: 42 }), true)
  for (const bad of [
    undefined,
    null,
    'closeTab',
    { seek: NaN },
    { seek: Infinity },
    'openURL',
    { play: true },
  ])
    assert.equal(validVideoAction(bad), false)
})

test('manual video entry starts under its button, remains in the work area and skips other screens', () => {
  const target = placeVideo(main, wide, 320)
  assert.deepEqual(videoLaunch(main, target, { x: 300, y: 700 }), {
    x: 140,
    y: 610,
    width: 320,
    height: 180,
  })
  assert.deepEqual(videoLaunch(main, target, { x: 3, y: 1110 }), {
    x: 10,
    y: 927,
    width: 320,
    height: 180,
  })
  assert.equal(videoLaunch(main, target, { x: -820, y: 300 }), undefined)
  assert.equal(videoLaunch(main, target, { x: Infinity, y: 300 }), undefined)
  assert.equal(videoLaunch(main, target, { x: target.x + 160, y: target.y + 90 }), undefined)
  const other = placeVideo(side, wide, 320)
  assert.deepEqual(videoLaunch(side, other, { x: -1350, y: 0 }), {
    x: -1430,
    y: -65,
    width: 320,
    height: 180,
  })
})

test('a daily pause expires at local midnight and never replaces an explicit block', () => {
  for (const date of [
    [2026, 2, 8],
    [2026, 10, 1],
    [2026, 11, 31],
  ] as const) {
    const [y, m, d] = date
    const site: import('../../src/shared/types').SitePreferences = { muted: true }
    const now = new Date(y, m, d, 0, 1).getTime()
    const midnight = new Date(y, m, d + 1).getTime()
    assert.equal(automaticPicture(undefined, now), 'allowed')
    changeAutomaticPicture(site, 'paused', now)
    assert.equal(site.picturePausedUntil, midnight)
    assert.equal(automaticPicture(site, midnight - 1), 'paused')
    assert.equal(automaticPicture(site, midnight), 'allowed')
    changeAutomaticPicture(site, 'blocked', now)
    changeAutomaticPicture(site, 'paused', now)
    assert.equal(automaticPicture(site, midnight), 'blocked')
    assert.deepEqual(site, { muted: true, pictureInPicture: false })
    changeAutomaticPicture(site, 'allowed', now)
    changeAutomaticPicture(site, 'paused', now)
    assert.equal(automaticPicture(site, now), 'paused')
    changeAutomaticPicture(site, 'allowed', now)
    assert.deepEqual(site, { muted: true, pictureInPicture: true })
  }
})

test('unplugging, rotating or rearranging the saved screen keeps the video size and corner', () => {
  const area = side.workArea
  const moved = { x: 850, y: 229, width: 1440, height: 835 }
  const movedScreen = { bounds: moved, workArea: moved }
  const free = { x: area.x + 130, y: area.y + 100, width: 400, height: 225 }
  assert.deepEqual(restoreVideo(movedScreen, wide, free, area), {
    ...free,
    x: moved.x + 130,
    y: moved.y + 100,
  })
  const small = {
    bounds: { x: 0, y: 0, width: 900, height: 630 },
    workArea: { x: 0, y: 25, width: 900, height: 545 },
  }
  for (const display of [main, side, movedScreen, small]) {
    for (const right of [false, true])
      for (const bottom of [false, true]) {
        const box = {
          x: area.x + (right ? area.width - 650 : 10),
          y: area.y + (bottom ? area.height - 370 : 10),
          width: 640,
          height: 360,
        }
        for (const aspect of [wide, 4 / 3, 9 / 16]) {
          const fit = fitVideo(display, aspect, 640)
          const work = display.workArea
          assert.deepEqual(restoreVideo(display, aspect, box, area), {
            ...fit,
            x: work.x + (right ? work.width - fit.width - 10 : 10),
            y: work.y + (bottom ? work.height - fit.height - 10 : 10),
          })
        }
      }
  }
})

test('a corner follows the longer drag direction through opposing drift at any aspect ratio', () => {
  for (const aspect of [9 / 16, 1, 16 / 9, 2.4]) {
    const box = { x: 570, y: 220, width: 432, height: Math.round(432 / aspect) }
    for (const edge of ['sw', 'ne', 'nw', 'se']) {
      const sx = edge.endsWith('w') ? -1 : 1
      const sy = edge.startsWith('n') ? -1 : 1
      for (const sign of [-1, 1]) {
        const change = (x: number, y: number) =>
          resizeVideo(main, aspect, box, edge, { x: x * sx * sign, y: y * sy * sign })
        for (const [x, y] of [
          [11, -9],
          [-9, 11],
          [32, -2],
          [-2, 32],
          [50, 0],
          [0, 50],
        ]) {
          const next = change(x, y)
          const context = JSON.stringify({ aspect, edge, sign, x, y, next, box })
          assert.equal(Math.sign(next.width - box.width), sign, context)
          assert.equal(next.x + (sx < 0 ? next.width : 0), box.x + (sx < 0 ? box.width : 0), context)
          assert.equal(next.y + (sy < 0 ? next.height : 0), box.y + (sy < 0 ? box.height : 0), context)
          const amount = x > 0 ? next.width - box.width : next.height - box.height
          assert.ok(Math.abs(amount - sign * Math.max(x, y)) <= Math.abs(Math.min(x, y)) + 1, context)
        }
      }
    }
  }
})

test('crossing the corner diagonal by one point never flips from one size to another', () => {
  for (const aspect of [9 / 16, 4 / 3, 16 / 9, 2.4]) {
    const box = { x: 510, y: 220, width: 380, height: Math.round(380 / aspect) }
    for (let y = -26; y <= 26; y++) {
      let last = resizeVideo(main, aspect, box, 'sw', { x: -66, y })
      for (let x = -65; x <= 66; x++) {
        const next = resizeVideo(main, aspect, box, 'sw', { x, y })
        const drop = last.width - next.width
        assert.ok(
          drop >= 0 && drop <= Math.ceil(Math.max(1, aspect)),
          JSON.stringify({ x, y, aspect, last, next }),
        )
        last = next
      }
    }
  }
})

test('pinching a video keeps its initial corner or center stationary on either display', () => {
  const free = { x: 156, y: 208, width: 401, height: 226 }
  const large = pinchVideo(main, wide, free, free.width, 0.2)
  assert.deepEqual(large.frame, { x: 116, y: 186, width: 481, height: 271 })
  const restored = pinchVideo(main, wide, free, large.frame.width + large.remainder, 1 / 1.2 - 1)
  assert.deepEqual(restored.frame, free)
  for (const display of [main, side]) {
    const { workArea: r } = display
    for (const x of [r.x + 10, r.x + r.width - 410])
      for (const y of [r.y + 10, r.y + r.height - 235]) {
        const frame = { x, y, width: 400, height: 225 }
        for (const delta of [-0.3, 0.4]) {
          const { frame: next } = pinchVideo(display, wide, frame, 400, delta)
          assert.equal(next.width, delta < 0 ? 280 : 560)
          assert.equal(next.height, Math.round(next.width / wide))
          assert.equal(next.x, x === r.x + 10 ? x : x + 400 - next.width)
          assert.equal(next.y, y === r.y + 10 ? y : y + 225 - next.height)
        }
      }
  }
})
test('pinching uses subpixel distance, stops at both limits, and can immediately reverse', () => {
  const frame = placeVideo(main, wide, 224)
  let width = frame.width
  for (let i = 0; i < 40; i++) {
    const next = pinchVideo(main, wide, frame, width, 0.001)
    width = next.frame.width + next.remainder
  }
  assert.ok(Math.abs(width - 224 * 1.001 ** 40) < 1e-6)
  const min = pinchVideo(main, wide, frame, width, -0.5)
  assert.deepEqual(min, { frame, remainder: 0 })
  const max = pinchVideo(main, wide, frame, 1050, 1.5)
  assert.deepEqual(max, { frame: placeVideo(main, wide, 1066), remainder: 0 })
  assert.equal(pinchVideo(main, wide, frame, max.frame.width, -0.01).frame.width, 1055)
})
