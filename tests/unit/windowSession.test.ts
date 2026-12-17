import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreFrame, restoreWindows } from '../../src/main/windowSession'
import { createWorkspace, openTab } from '../../src/shared/workspace'

const screen = { x: 0, y: 33, width: 1440, height: 810 }
const external = { x: -1910, y: -48, width: 1910, height: 1020 }
const frame = { x: -1900, y: -27, width: 1200, height: 900 }

test('a left-hand screen retains negative positions and a missing one makes room for the title bar', () => {
  assert.deepEqual(restoreFrame(frame, [screen, external]), frame)
  assert.deepEqual(restoreFrame(frame, [screen]), { x: 0, y: 33, width: 1200, height: 810 })
  assert.deepEqual(restoreFrame({ ...frame, x: 1e9, y: 2e8, width: 520, height: 311 }, [screen]), {
    x: 850,
    y: 483,
    width: 590,
    height: 360,
  })
  assert.equal(restoreFrame({ ...frame, x: NaN }, [screen]), undefined)
  assert.equal(restoreFrame({ ...frame, height: -19 }, [screen]), undefined)
})
test('only valid selections survive a moved tab and at most one reopened window owns its panes', () => {
  const data = createWorkspace()
  data.onboarded = true
  const [here, there] = data.spaces
  const tab = openTab(data, 'https://example.org', { spaceId: here.id, zone: 'today' })
  const raw = {
    frame,
    spaceId: here.id,
    selected: { [here.id]: tab.id, [there.id]: tab.id, removed: 'stale' },
    layout: {
      sidebarWidth: 1000,
      toolbar: true,
      sidebarHidden: true,
      folders: { missing: false },
      collapsed: { [here.id]: true, stale: false },
    },
  }
  const list = [
    null,
    42,
    { ...raw, spaceId: 'missing' },
    raw,
    raw,
    { ...raw, selected: { [here.id]: null } },
  ]
  const result = restoreWindows(list, data, [screen])
  assert.equal(result.length, 3)
  assert.deepEqual(result[0].selected, { [here.id]: tab.id })
  assert.deepEqual(result[0].layout, {
    sidebarWidth: 500,
    toolbar: true,
    sidebarHidden: true,
    folders: {},
    collapsed: { [here.id]: true },
  })
  assert.deepEqual(
    result.map((w) => [w.active, w.inactive, w.sharedTab]),
    [
      [tab.id, false, false],
      [tab.id, true, true],
      [null, true, false],
    ],
  )
  data.settings.restoreTabs = false
  assert.deepEqual(restoreWindows(list, data, [screen]), [])
  data.settings.restoreTabs = true
  data.onboarded = false
  assert.deepEqual(restoreWindows(list, data, [screen]), [])
})
