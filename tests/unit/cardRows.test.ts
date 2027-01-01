import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, newFolder, pageFor, tabFor } from '../../src/shared/workspace'
import { cardIndex, cardBand } from '../../src/shared/cardRows'

test('Library rows account for an empty drop target, folded content and Today groups without headings', () => {
  const data = createWorkspace()
  const space = data.spaces[1]
  const parent = newFolder('Letters')
  const empty = newFolder('Inbox')
  data.items[parent.id] = parent
  data.items[empty.id] = empty
  space.pinned.push(parent.id)
  parent.children.push(empty.id)
  for (let i = 0; i < 180; i++) {
    const tab = tabFor(pageFor('https://example.test/'))
    data.items[tab.id] = tab
    if (i < 70) parent.children.push(tab.id)
    else {
      tab.todayGroup = { id: 'topic', title: 'History' }
      space.today.push(tab.id)
    }
  }
  const index = cardIndex(data, space, {})
  assert.ok(index.large)
  assert.equal(index.gapHeight(0, 3), 36 + 36 + 22 + 5 + 36)
  assert.equal(cardIndex(data, space, { [empty.id]: false }).gapHeight(0, 3), 36 + 36 + 5 + 36)
  const all = index.rows(0, 12000)
  assert.equal(all.today.length, space.today.length)
  assert.equal(index.gapHeight(0, 182), 36 + 36 + 22 + 70 * 41 + 30 + 110 * 41 - 5)
  const folded = cardIndex(data, space, { [parent.id]: false })
  assert.equal(folded.large, false)
  assert.equal(folded.gapHeight(0, 2), 36 + 30 + 36)
  const rows = index.rows(6150, 6500, parent.children[13], parent.children[67])
  assert.equal(rows.pinned.length, 1)
  const root = rows.pinned[0]
  assert.ok('line' in root)
  assert.deepEqual(
    root.nested.flatMap((part) => ('line' in part ? [part.line.id] : [])),
    [...parent.children.slice(12, 15), parent.children[67]],
  )
  assert.deepEqual(cardBand(41 * 8 + 54, 300), { from: 0, end: 41 * 8 * 3 + 300 })
})
