import test from 'node:test'
import assert from 'node:assert/strict'
import { sidebarDrag, musicSite, offeredSlot, dragSpaceDirection } from '../../src/shared/sidebar'

test('sidebar movement respects speed, the default notch and the hide threshold', () => {
  const drag = (width: number, velocity = 22) => sidebarDrag(260, width - 260, velocity, 1600)
  assert.deepEqual(drag(242), { hidden: false, width: 242 })
  assert.equal(drag(240).width, 228)
  assert.equal(drag(216).width, 228)
  assert.equal(drag(214).width, 214)
  assert.equal(drag(220, 500).width, 220)
  assert.equal(drag(163).width, 164)
  assert.equal(drag(600).width, 500)
  assert.deepEqual(drag(81), { hidden: true, width: 260 })
  assert.deepEqual(drag(82), { hidden: false, width: 164 })
  assert.equal(sidebarDrag(200, 20, 4, 1000, false).width, 220)
})

test('a restored width stays separate from a clipped or moving divider', () => {
  assert.deepEqual(sidebarDrag(500, -30, -40, 804), { hidden: false, width: 372 })
  assert.deepEqual(sidebarDrag(500, -1, 0, 804, false), { hidden: false, width: 401 })
  assert.deepEqual(sidebarDrag(500, -322, -540, 804), { hidden: true, width: 500 })
  assert.deepEqual(sidebarDrag(228, -28, -590, 1024, false, 70), { hidden: true, width: 228 })
  assert.deepEqual(sidebarDrag(228, 50, 322, 1024, false, 151.7), { hidden: false, width: 202 })
})

test('music playback decorations are limited to music sites', () => {
  assert.equal(musicSite('open.spotify.com'), true)
  assert.equal(musicSite('music.youtube.com'), true)
  assert.equal(musicSite('youtube.com'), false)
  assert.equal(musicSite('notspotify.com'), false)
})

import { favoriteDrop, favoriteGrid } from '../../src/shared/sidebar'
import { primaryPalette } from '../../src/shared/colors'

test('Favorite rows keep equal width across the 228 pt breakpoint and incomplete last rows', () => {
  for (const [width, n, expected] of [
    [228, 4, 4],
    [227, 4, 2],
    [200, 4, 2],
    [140, 4, 2],
    [100, 4, 1],
    [347, 5, 3],
    [347, 6, 3],
    [347, 7, 4],
    [347, 9, 3],
    [200, 9, 3],
    [140, 6, 2],
  ]) {
    const grid = favoriteGrid(width, n)
    assert.equal(grid.columns, expected)
    for (let i = 0; i < n; i++) {
      const box = grid.frame(i)
      assert.equal(grid.slot(box.left + box.width / 2, box.top + 20), i)
      assert.equal(box.width, grid.frame(0).width)
      assert.ok(box.width >= 47)
    }
  }
  assert.deepEqual(favoriteGrid(347, 4).frame(1), { left: 85, top: 0, width: 76.75, height: 47 })
  assert.equal(favoriteGrid(347, 4).frame(3).left, 254.5)
  assert.equal(favoriteGrid(228, 5).slot(203, 95), 4)
  const thirds = favoriteGrid(349, 9)
  assert.deepEqual(
    [0, 1, 2].map((i) => thirds.frame(i, 1).left),
    [0, 114, 227],
  )
  assert.equal(thirds.frame(1, 1).width, 106)
  assert.deepEqual(
    [0, 1, 2].map((i) => thirds.frame(i, 2).left),
    [0, 113.5, 227.5],
  )
  assert.equal(thirds.frame(1, 2).width, 341 / 3 - 8)
  assert.equal(favoriteGrid(230, 4).frame(1, 1).width, 47.5)
  assert.deepEqual(favoriteDrop(['a', 'b', 'c', 'd'], 'b', 3), { order: ['a', 'c', 'd', 'b'], index: 4 })
  assert.deepEqual(favoriteDrop(['a', 'b', 'c', 'd'], 'e', 1), {
    order: ['a', 'e', 'b', 'c', 'd'],
    index: 1,
  })
})

test('theme glyph tones preserve dark colors, pale greens and slate saturation', () => {
  assert.equal(primaryPalette('#666789').shadedDark, '#545571')
  assert.equal(primaryPalette('#26456b').shadedDark, '#26456b')
  assert.equal(primaryPalette('#defdeb').tintedLight, '#defdeb')
  assert.equal(primaryPalette('#01021f').midTone, '#8389ff')
  assert.equal(primaryPalette().shadedDark, '#1f2aff')
  // 93% is below 0.85 linear luminance. The next whole step rounds to 240.
  assert.equal(primaryPalette('#000000').tintedLight, '#f0f0f0')
})

test('feedback follows changes in the proposed operation and ignores motion over the same slot', () => {
  const target = { spaceId: 's', zone: 'pinned' as const, index: 2 }
  const above = { target, over: 'first', x: 50, y: 104 }
  const below = { target, over: 'second', x: 70, y: 108 }
  assert.equal(offeredSlot(above), offeredSlot(below))
  assert.notEqual(offeredSlot(above), offeredSlot({ target: { ...target, folderId: 'a' } }))
  assert.notEqual(offeredSlot(above), offeredSlot({ target: { ...target, index: 3 } }))
  assert.notEqual(offeredSlot(above), offeredSlot({ target: { ...target, zone: 'favorites' } }))
  const split = {
    tabId: 'second',
    kind: 'insert',
    axis: 'horizontal',
    surface: 'row',
    index: 0,
    count: 1,
  } as const
  assert.notEqual(offeredSlot(above), offeredSlot({ split }))
  assert.notEqual(offeredSlot({ split }), offeredSlot({ split: { ...split, index: 1 } }))
  assert.equal(offeredSlot({}), undefined)
})

import { extensionGrid, toolbarPinLimit } from '../../src/shared/sidebar'

test('extension pins use the field while the address fits, then fill balanced rows above Favorites', () => {
  for (const [w, n] of [
    [240, 3],
    [252, 4],
    [262, 4],
    [300, 5],
    [347, 7],
  ])
    assert.equal(extensionGrid(w, n), undefined)
  for (const [w, n] of [
    [240, 4],
    [245, 4],
    [200, 5],
    [270, 7],
    [300, 7],
    [320, 7],
    [347, 8],
  ])
    assert.deepEqual(extensionGrid(w, n), { rows: 1, columns: n })
  assert.deepEqual(extensionGrid(200, 11), { rows: 3, columns: 4 })
  for (const width of [240, 300, 347])
    assert.deepEqual(extensionGrid(width, 11), { rows: 2, columns: 6 })
})
test('a narrow toolbar keeps its domain centred by dropping the first pins', () => {
  const fit = (window: number, address = 125) => toolbarPinLimit(window - 240 - 8, address, 68)
  assert.equal(fit(1100), 7)
  assert.equal(fit(800), 2)
  assert.equal(fit(800, 250), 2)
  assert.equal(fit(800, 310), 1)
  assert.equal(fit(500), 0)
})

test('cross-Space drag uses the visible edges, stops at either end and yields to the split zone', () => {
  const direction = (x: number, i = 1) => dragSpaceDirection(x, 10, 238, i, 3)
  assert.equal(direction(16), -1)
  assert.equal(direction(-14), -1)
  assert.equal(direction(11, 0), 0)
  assert.equal(direction(17), 0)
  assert.equal(direction(231), 0)
  assert.equal(direction(232), 1)
  assert.equal(direction(262), 1)
  assert.equal(direction(263), 0)
  assert.equal(direction(238, 2), 0)
})

import { spaceDock } from '../../src/shared/sidebar'

test('the dock fits the side controls and rounds each shared pitch down to half a point', () => {
  for (const [count, small, wide] of [
    [1, 34, 34],
    [5, 34, 34],
    [7, 31, 31],
    [8, 27, 27],
    [9, 24, 24],
    [12, 17.5, 22],
    [16, 13, 22],
    [22, 9, 22],
  ]) {
    const dock = spaceDock(300, count)
    assert.deepEqual([dock.small, dock.wide], [small, wide])
    assert.equal(dock.squeezed, small !== wide)
    assert.ok(dock.left(count, 0) <= 217)
  }
  assert.equal(spaceDock(303, 10).squeezed, false)
  assert.equal(spaceDock(302, 10).squeezed, true)
  assert.equal(spaceDock(164, 40).small, 8)
  assert.equal(spaceDock(300, 80).left(80, 52), 654)
})

test('a crowded dock keeps the pointer in the enlarged cell and hits all reorder slots', () => {
  for (const count of [1, 4, 7, 12, 16, 22, 40]) {
    const dock = spaceDock(300, count)
    for (let active = 0; active < count; active++) {
      assert.equal(dock.hit(-1, active), 0)
      assert.equal(dock.hit(1000, active), count - 1)
      for (let i = 0; i < count; i++) {
        const left = dock.left(i, active)
        const right = dock.left(i + 1, active)
        assert.equal(right - left, active === i ? dock.wide : dock.small)
        for (const x of [left, right - 0.01]) {
          assert.equal(dock.hit(x, active), i)
          assert.equal(dock.hit(x, i), i)
        }
      }
    }
  }
})
