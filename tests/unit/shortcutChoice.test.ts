import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { pageShortcuts } from '../../src/main/shortcutChoice'
import type { Events, Requests } from '../../src/shared/bridge'
import type { WindowContext } from '../../src/main/windows'
import type { PageKeyProbe } from '../../src/shared/shortcutCode'

function setup() {
  const events: Events['pageKey'][] = []
  const frames: PageKeyProbe[] = []
  const no = () => false
  const guest = Object.assign(new EventEmitter(), {
    ipc: new EventEmitter(),
    id: 21,
    mainFrame: {},
    isDestroyed: no,
    setIgnoreMenuShortcuts: () => {},
    send: (_: string, probe: PageKeyProbe) => frames.push(probe),
  })
  const ctx = {
    ready: true,
    store: { data: { settings: { priorities: {} } } },
    window: {
      isFocused: () => true,
      isDestroyed: no,
      webContents: {
        isDestroyed: no,
        send: (name: string, event: Events['pageKey']) => {
          assert.equal(name, 'arc:notice:pageKey')
          events.push(event)
        },
      },
    },
  }
  const info = { active: true }
  const { dispatch } = pageShortcuts(
    ctx as unknown as WindowContext,
    guest as unknown as WebContents,
    () => info as Requests['guestInfo'][0],
  )
  const press = (cmd = 'sidebar', stroke = 'Mod+S') => {
    dispatch(
      { preventDefault: () => assert.fail('site did not get first press') } as unknown as Electron.Event,
      { code: 'KeyS', isAutoRepeat: false } as Electron.Input,
      stroke,
      cmd,
    )
    return frames.at(-1)!.token
  }
  const answer = (id: number, handled: boolean) =>
    guest.ipc.emit('arc:page-key-result', { senderFrame: guest.mainFrame }, id, handled)
  return { press, answer, events, guest, info }
}

test('Use Both offers a second press at 200 ms, then accepts one late answer for that offer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { press, answer, events } = setup()
  const key = press()
  t.mock.timers.tick(199)
  assert.equal(events.length, 0)
  t.mock.timers.tick(1)
  assert.deepEqual(events, [
    { guestId: 21, cmd: 'sidebar', stroke: 'Mod+S', handled: true, offerId: key },
  ])
  t.mock.timers.tick(150)
  answer(key, false)
  assert.equal(events[1].offerId, key)
  assert.equal(events[1].handled, false)
  answer(key, false)
  t.mock.timers.tick(500)
  assert.equal(events.length, 2)
})

test('an immediate result has no delay, a late claim never repeats an offer and expired answers stay ignored', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { press, answer, events } = setup()
  answer(press(), true)
  assert.equal(events[0].handled, true)
  assert.equal(events[0].offerId, undefined)
  const claimed = press()
  t.mock.timers.tick(275)
  answer(claimed, true)
  assert.equal(events.length, 2)
  const lost = press()
  t.mock.timers.tick(510)
  answer(lost, false)
  assert.equal(events.length, 3)
  assert.equal(events[2].offerId, lost)
  assert.equal(events[2].handled, true)
})

test('no early offer for Prefer Websites, Exit, superseded keys or a page that lost focus', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { press, answer, events, guest, info } = setup()
  press()
  const web = press('history', 'Mod+Y')
  t.mock.timers.tick(230)
  answer(web, true)
  const exit = press('escape', 'Escape')
  t.mock.timers.tick(250)
  assert.equal(events.length, 0)
  answer(exit, false)
  assert.equal(events[0].cmd, 'escape')
  assert.equal(events[0].handled, false)
  press()
  guest.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  t.mock.timers.tick(560)
  press()
  info.active = false
  t.mock.timers.tick(560)
  assert.equal(events.length, 1)
})
