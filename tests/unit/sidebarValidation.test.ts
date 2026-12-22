import test from 'node:test'
import assert from 'node:assert/strict'
import { freeze, produce, produceWithPatches, type Patch } from 'immer'
import { WorkspaceStore } from '../../src/main/storage'
import {
  createWorkspace,
  makeFolder,
  moveItems,
  openTab,
  selectTab,
  tabById,
  tabInSpace,
  tabsIn,
  validateWorkspace,
} from '../../src/shared/workspace'
import { applyWorkspacePatches } from '../../src/shared/archivePatches'

function workspace() {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const destination = { spaceId: a.id, zone: 'pinned' as const }
  const favorite = openTab(data, 'https://a.example/', { ...destination, zone: 'favorites' })
  const pin = openTab(data, 'https://b.example/', destination)
  const folderId = makeFolder(data, destination, 'Travel', [pin.id])!
  const sub = makeFolder(data, { ...destination, folderId }, 'Vienna')!
  const today = openTab(data, 'https://c.example/', { spaceId: b.id, zone: 'today' })
  return { data: freeze(validateWorkspace(data), true), favorite, pin, today, folderId, sub }
}

test('membership matches the whole tree even after several moves in one draft', () => {
  const { data, favorite, pin, today, sub } = workspace()
  const changed = produce(data, (draft) => {
    const [a, b] = draft.spaces
    const check = () => {
      for (const space of draft.spaces) {
        const expected = new Set(tabsIn(draft, space))
        for (const id of [...Object.keys(draft.items), 'absent']) {
          assert.equal(tabInSpace(draft, space, id), expected.has(id))
        }
      }
    }
    check()
    moveItems(draft, [today.id], { spaceId: a.id, zone: 'pinned', folderId: sub })
    selectTab(draft, today.id, a.id)
    assert.equal(a.activeId, today.id)
    check()
    moveItems(draft, [pin.id], { spaceId: b.id, zone: 'today' })
    moveItems(draft, [favorite.id], { spaceId: a.id, zone: 'pinned', folderId: sub })
    check()
    const another = makeFolder(draft, { spaceId: a.id, zone: 'pinned', folderId: sub })!
    openTab(draft, 'https://d.example/', { spaceId: a.id, zone: 'pinned', folderId: another })
    check()
  })
  validateWorkspace(changed)
})

test('incremental tab and selection checks accept exactly the same edits as a complete validation', () => {
  const { data, pin, favorite, today, folderId } = workspace()
  const store = new WorkspaceStore(undefined, data)
  const [a, b] = data.spaces
  // Prime the validation cache with a real, accepted change.
  assert.equal(store.commit(0, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Vienna' }]), null)
  const edit = (path: (string | number)[], value: unknown): Patch => ({ op: 'replace', path, value })
  const change = (field: string, value: unknown) => edit(['items', pin.id, field], value)
  const page = (field: string, value: unknown) => edit(['items', pin.id, 'pages', 0, field], value)
  const active = (index: number, value: string) => edit(['spaces', index, 'activeId'], value)
  const cases: Patch[] = [
    active(0, favorite.id),
    active(0, pin.id),
    active(1, favorite.id),
    active(1, today.id),
    active(0, today.id),
    active(1, pin.id),
    active(0, folderId),
    active(0, 'missing'),
    edit(['lastSpaceId'], 'missing'),
    edit(['lastSpaceId'], b.id),
    change('weights', [NaN]),
    change('weights', [0.8]),
    change('axis', 'none'),
    change('id', favorite.id),
    change('activePage', today.pages[0].id),
    change('kind', 'folder'),
    change('pages', today.pages),
    change('todayGroup', { id: 'x', title: 'Wrong zone' }),
    page('id', today.pages[0].id),
    page('id', ''),
    page('url', 'invalid'),
    page('home', { url: 'invalid' }),
    edit(['items', folderId, 'children', 0], favorite.id),
    edit(['spaces', 0, 'today'], [pin.id]),
    edit(['spaces', 0, 'profileId'], 'missing'),
    edit(['profiles', 0, 'favorites'], [pin.id]),
    edit(['spaces', 1, 'id'], a.id),
    page('url', 'https://travel.example/book'),
    page('muted', true),
    change('name', 'Flights'),
    { op: 'remove', path: ['items', pin.id] },
    { op: 'remove', path: ['items', pin.id, 'pages', 0] },
  ]
  let valid = 0,
    rejected = 0
  for (const candidate of cases) {
    const before = store.snapshot()
    const batch = [change('lastActive', before.revision + 1), candidate]
    let expected
    try {
      expected = validateWorkspace(applyWorkspacePatches(before.data, batch))
    } catch {
      /* reject */
    }
    const result = store.commit(before.revision, batch)
    if (!expected) {
      rejected++
      assert.ok(result && 'rejected' in result, JSON.stringify(candidate))
      assert.equal(store.data, before.data)
      assert.equal(store.revision, before.revision)
    } else {
      valid++
      assert.equal(result, null)
      assert.deepEqual(store.data, expected)
    }
  }
  assert.ok(valid >= 8 && rejected >= 20)
  // Subsequent real changes to the forest still take the full path.
  const [next, patches] = produceWithPatches(store.data, (draft) => {
    moveItems(draft, [pin.id], { spaceId: b.id, zone: 'today' })
    selectTab(draft, pin.id, b.id)
    tabById(draft, pin.id)!.pages[0].title = 'Moved'
  })
  assert.equal(store.commit(store.revision, patches), null)
  assert.deepEqual(store.data, validateWorkspace(next))
  assert.ok(store.commit(store.revision, [active(0, pin.id)]))
})
