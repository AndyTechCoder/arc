import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from '../../src/main/storage'
import { watchSiteBlockExpiry } from '../../src/main/siteBlockExpiry'
import { sitePermission } from '../../src/shared/permissions'

test('the next site block deadline follows changed Profiles, long waits and a canceled clock', async (t) => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const store = new WorkspaceStore()
  const origin = 'https://timers.example'
  const first = now + 120_000
  const later = first + 35 * 86_400_000
  const rule = (sound: number) => ({ [origin]: { sound, images: later } })
  const profile = () => store.data.profiles[0]
  profile().timedSiteBlocks = rule(first)
  const stop = watchSiteBlockExpiry(store)
  t.after(stop)
  const replace = async (value: number) => {
    assert.equal(
      store.commit(store.revision, [
        { op: 'replace', path: ['profiles', 0, 'timedSiteBlocks'], value: rule(value) },
      ]),
      null,
    )
    await Promise.resolve()
  }
  await replace(first + 100)
  t.mock.timers.tick(120_000)
  assert.equal(sitePermission(profile(), origin, 'sound'), 'deny')
  assert.equal(store.revision, 1)
  t.mock.timers.tick(100)
  assert.deepEqual(profile().timedSiteBlocks, { [origin]: { images: later } })
  assert.equal(store.revision, 2)
  await Promise.resolve()
  t.mock.timers.tick(0x7fff_ffff)
  assert.equal(sitePermission(profile(), origin, 'images'), 'deny')
  assert.equal(store.revision, 2)
  t.mock.timers.tick(later - Date.now())
  assert.equal(profile().timedSiteBlocks, undefined)
  assert.equal(store.revision, 3)
  await replace(later + 1000)
  stop()
  t.mock.timers.tick(2000)
  assert.equal(store.revision, 4)
  assert.equal(sitePermission(profile(), origin, 'sound'), 'allow')
})
