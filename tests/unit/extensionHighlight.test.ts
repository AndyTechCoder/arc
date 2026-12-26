import test from 'node:test'
import assert from 'node:assert/strict'
import { highlightedPages, extensionHighlight } from '../../src/shared/extensionHighlight'
import {
  createWorkspace,
  makeFolder,
  newProfile,
  newSpace,
  openTab,
  pageFor,
} from '../../src/shared/workspace'

function fixture() {
  const data = createWorkspace()
  const [first, second] = data.spaces
  const favorite = openTab(data, 'https://calendar.test/', { spaceId: first.id, zone: 'favorites' })
  const split = openTab(data, 'https://left.test/', { spaceId: first.id, zone: 'today' })
  split.pages.push(pageFor('https://right.test/'))
  const folderId = makeFolder(data, { spaceId: second.id, zone: 'pinned' }, 'Plans')!
  const project = openTab(data, 'https://work.test/', { spaceId: second.id, zone: 'pinned', folderId })
  const profile = newProfile('Personal')
  data.profiles.push(profile)
  const third = newSpace('Garden', profile.id)
  data.spaces.push(third)
  const other = openTab(data, 'https://personal.test/', { spaceId: third.id, zone: 'today' })
  return { data, first, second, favorite, split, folderId, project, other, third }
}

test('split highlights contain all panes with the selected pane first, while Peek stays independent', () => {
  const { data, favorite, split, folderId } = fixture()
  const [left, right] = split.pages.map((p) => p.id)
  assert.deepEqual(highlightedPages(data, right, split, [split.id, favorite.id, folderId]), [
    right,
    left,
    favorite.pages[0].id,
  ])
  assert.deepEqual(highlightedPages(data, 'peek', split, []), ['peek'])
  assert.deepEqual(highlightedPages(data, undefined, undefined, []), [])
})

test('highlighting a shared Favorite and a nested pin selects their common Space and preserves the first page', () => {
  const { data, favorite, first, second, project, split } = fixture()
  const shared = favorite.pages[0].id
  const plan = (...pages: string[]) => extensionHighlight(data, pages, first.profileId, first.id)
  assert.deepEqual(plan(shared), { spaceId: first.id, active: shared, ids: [favorite.id] })
  assert.deepEqual(plan(shared, project.pages[0].id, shared), {
    spaceId: second.id,
    active: shared,
    ids: [favorite.id, project.id],
  })
  assert.deepEqual(plan(split.pages[1].id, split.pages[0].id), {
    spaceId: first.id,
    active: split.pages[1].id,
    ids: [split.id],
  })
})

test('a stale pane, mixed Spaces and other Profiles cannot produce a partial selection', () => {
  const { data, first, third, project, other, split } = fixture()
  const plan = (...pages: string[]) => extensionHighlight(data, pages, first.profileId, first.id)
  assert.equal(plan(), undefined)
  assert.equal(plan(other.pages[0].id), undefined)
  assert.equal(plan(split.pages[0].id, project.pages[0].id), undefined)
  assert.equal(plan(split.pages[0].id, other.pages[0].id), undefined)
  assert.equal(plan(split.pages[0].id, 'missing'), undefined)
  assert.equal(extensionHighlight(data, [split.pages[0].id], third.profileId, first.id), undefined)
})
