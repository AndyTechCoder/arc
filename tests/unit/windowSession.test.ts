import test from 'node:test'
import assert from 'node:assert/strict'
import type { WindowContext } from '../../src/main/windows'
import { EventEmitter } from 'node:events'
import { focusedFrameState, frameOnReturn } from '../../src/main/fullscreen'
import { WindowSession, restoreFrame, restoreWindows } from '../../src/main/windowSession'
import { createWorkspace, openTab, pageFor } from '../../src/shared/workspace'

const screen = { x: 0, y: 33, width: 1440, height: 810 }
const external = { x: -1910, y: -48, width: 1910, height: 1020 }
const frame = { x: -1900, y: -27, width: 1200, height: 900 }

test('leaving a Mac Space recovers the user frame if AppKit returned the initial welcome frame', () => {
  const display = { id: 8, workArea: { x: 0, y: 31, width: 1024, height: 696 } }
  const original = { x: 36, y: 31, width: 952, height: 696 }
  const chosen = { x: 23, y: 52, width: 876, height: 552 }
  const saved = { frame: chosen, maximized: false, display: display.id }
  assert.deepEqual(frameOnReturn(saved, original, display), chosen)
  assert.equal(frameOnReturn(saved, chosen, display), undefined)
  assert.equal(frameOnReturn({ ...saved, maximized: true }, original, display), undefined)
  assert.equal(frameOnReturn(saved, original, { ...display, id: 3 }), undefined)
  assert.equal(
    frameOnReturn(saved, original, { id: 8, workArea: { ...screen, height: 480 } }),
    undefined,
  )
  assert.deepEqual(
    frameOnReturn({ ...saved, frame }, { ...frame, y: 0 }, { id: 8, workArea: external }),
    frame,
  )
})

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
test('a saved pane must belong to that window’s selected split in the same Space', () => {
  const data = createWorkspace()
  data.onboarded = true
  const [first, second] = data.spaces
  const split = openTab(data, 'https://example.org', { spaceId: first.id, zone: 'favorites' })
  split.pages.push(pageFor('https://example.com'))
  const [left, right] = split.pages.map((p) => p.id)
  const raw = {
    frame,
    spaceId: first.id,
    layout: {},
    selected: { [first.id]: split.id, [second.id]: split.id },
    selectedPanes: { [first.id]: left, [second.id]: right, stale: left },
  }
  const windows = restoreWindows(
    [
      raw,
      { ...raw, selectedPanes: { [first.id]: right, [second.id]: 'other' } },
      { ...raw, selected: { [first.id]: null } },
    ],
    data,
    [screen],
  )
  assert.deepEqual(
    windows.map((w) => w.selectedPanes),
    [{ [first.id]: left, [second.id]: right }, { [first.id]: right }, undefined],
  )
  split.pages.pop()
  assert.equal(restoreWindows([raw], data, [screen])[0].selectedPanes, undefined)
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
    { ...raw, stayOnTop: true },
    { ...raw, stayOnTop: 'yes' },
    { ...raw, selected: { [here.id]: null } },
  ]
  const result = restoreWindows(list, data, [screen])
  assert.equal(result.length, 3)
  assert.deepEqual(
    result.map((w) => w.stayOnTop),
    [true, false, false],
  )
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

test('a native window disappearing during the bounds read never loses its live sibling', () => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.restoreTabs = true
  const ctx = (id: number) =>
    ({
      options: { mode: 'browser' },
      state: { spaceId: data.spaces[0].id, layout: {} },
      window: Object.assign(new EventEmitter(), {
        webContents: { id, isDestroyed: () => false },
        isDestroyed: () => false,
        isMaximized: () => false,
        isFullScreen: () => false,
        isMinimized: () => false,
        isAlwaysOnTop: () => true,
        getNormalBounds() {
          if (id === 1) throw new TypeError('Object has been destroyed')
          return frame
        },
      }),
    }) as unknown as WindowContext
  const live = ctx(2),
    closing = ctx(1)
  let snapshot: unknown
  const session = new WindowSession(
    {
      put: (_: string, value: unknown) => {
        snapshot = value
      },
    } as ConstructorParameters<typeof WindowSession>[0],
    { data } as ConstructorParameters<typeof WindowSession>[1],
    () => [closing, live],
    () => 1,
  )
  session.track(closing)
  session.track(live)
  session.finish()
  assert.deepEqual(snapshot, [
    {
      frame,
      maximized: false,
      fullscreen: false,
      minimized: false,
      stayOnTop: true,
      spaceId: data.spaces[0].id,
      layout: {},
      selected: {},
    },
  ])
})

test('menu focus reads ignore an already released native frame without swallowing unrelated errors', () => {
  let failing = ''
  const get = (name: string) => () => {
    if (failing === name) throw new TypeError('Object has been destroyed')
    return name !== 'fullscreen'
  }
  const win = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false },
    isFocused: get('focus'),
    isFullScreen: get('fullscreen'),
    isAlwaysOnTop: get('floating'),
  }
  const ctx = { window: win } as unknown as WindowContext
  for (failing of ['focus', 'fullscreen', 'floating']) {
    assert.equal(focusedFrameState(ctx), undefined)
  }
  failing = ''
  assert.deepEqual(focusedFrameState(ctx), { fullscreen: false, floating: true })
  win.isFullScreen = () => {
    throw new TypeError('Unexpected read failure')
  }
  assert.throws(() => focusedFrameState(ctx), /Unexpected read failure/)
})
