import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  selectRow,
  selectedPages,
  selectionPins,
  type RowSelection,
} from '../../src/shared/sidebarSelection'
import { sidebarMenu } from '../../src/shared/sidebarMenu'
import { collectLinks, linksIn } from '../../src/shared/sharing'
import {
  createWorkspace,
  makeFolder,
  moveItems,
  openTab,
  selectionContents,
  selectionRoots,
  validateWorkspace,
} from '../../src/shared/workspace'

function setup() {
  const data = createWorkspace('blank')
  const space = data.spaces[0]
  const pos = { zone: 'pinned', spaceId: space.id } as const
  const add = (name: string, folderId?: string) =>
    openTab(data, 'https://site.test/' + name, { ...pos, folderId }).id
  const a = add('a')
  const folder = makeFolder(data, pos, 'Work')!
  const b = add('b', folder)
  const nested = makeFolder(data, { ...pos, folderId: folder }, 'Week')!
  const c = add('c', nested)
  const d = add('d')
  const e = add('e')
  const today = openTab(data, 'https://site.test/today', { ...pos, zone: 'today' }).id
  const layout = {
    collapsed: {} as Record<string, boolean>,
    folders: { [folder]: true, [nested]: true },
  }
  const click = (active: string, previous: RowSelection, id: string, shift = false) =>
    selectRow(data, space, layout, active, previous, id, shift)
  return { data, space, pos, a, b, c, d, e, folder, nested, today, layout, click }
}
const empty = { multi: [] }
test('a repeated Shift range keeps the clicked end free to shrink, reverse or stop at a section boundary', () => {
  const { a, b, c, d, e, folder, nested, today, layout, click } = setup()
  let selection = click(d, empty, b, true)
  assert.deepEqual(selection.multi, [b, nested, c, d])
  selection = click(d, selection, c, true)
  assert.deepEqual(selection.multi, [c, d])
  selection = click(d, selection, e, true)
  assert.deepEqual(selection.multi, [d, e])
  assert.deepEqual(click(d, selection, today, true).multi, [d, e])
  assert.deepEqual(click(today, empty, folder, true).multi, [])
  layout.folders[folder] = false
  assert.deepEqual(click(a, empty, d, true).multi, [a, folder, d])
  assert.deepEqual(click(c, empty, a, true).multi, [a, folder, c])
  assert.deepEqual(click(a, empty, a, true).multi, [])
})

test('Command can combine folders and tabs, then Shift starts from the most recent Command pick', () => {
  const { a, b, c, d, e, folder, nested, today, click } = setup()
  let selection = click(a, empty, nested)
  assert.deepEqual(selection.multi, [a, nested])
  selection = click(a, selection, d, true)
  assert.deepEqual(selection.multi, [a, nested, c, d])
  selection = click(a, selection, b, true)
  assert.deepEqual(selection.multi, [a, b, nested])
  selection = click(a, selection, e)
  assert.deepEqual(click(a, selection, a).multi, [a, b, nested, e])
  assert.deepEqual(click(a, selection, nested).multi, [a, b, e])
  assert.deepEqual(click(today, empty, folder).multi, [folder, today])
})

test('mixed picks on any row have one menu, one copy of each URL and one movable tree', () => {
  const { data, space, pos, a, b, c, d, folder, nested } = setup()
  const ids = [a, folder, b, nested, c]
  for (const id of ids) {
    const menu = sidebarMenu(data, { id, ids, spaceId: space.id, current: a, playing: new Set() })
    assert.deepEqual(
      menu.map((e) => e.label ?? '|'),
      [
        'Copy Links',
        'Share 5 Items…',
        '|',
        'Open in Split View',
        'Move to',
        'New Folder with 5 Items',
        '|',
        'Delete',
      ],
    )
    assert.equal(menu.find((e) => e.id === 'split')?.disabled, true)
    assert.equal(menu.at(-1)?.id, 'remove')
  }
  assert.deepEqual(selectionContents(data, ids), [a, folder, b, nested, c])
  assert.deepEqual(selectionRoots(data, ids), [a, folder])
  assert.deepEqual(
    linksIn(collectLinks(data, ids).items).map((p) => p.url),
    ['https://site.test/a', 'https://site.test/b', 'https://site.test/c'],
  )
  assert.equal(moveItems(data, ids, { ...pos, folderId: nested }), false)
  assert.equal(moveItems(data, ids, { ...pos, zone: 'today' }), false)
  const other = makeFolder(data, pos, 'Other', ids)!
  const item = data.items[other]
  assert.ok(item.kind === 'folder')
  assert.deepEqual(item.children, [a, folder])
  assert.deepEqual(selectionContents(data, [other]), [other, ...ids])
  assert.ok(space.pinned.includes(d))
  validateWorkspace(data)
})

test('pinning a selection respects folders, other Spaces and the order of tabs', () => {
  const { data, space, pos, a, b, c, d, folder, nested, today } = setup()
  const next = openTab(data, 'https://site.test/newer', { ...pos, zone: 'today' }).id
  assert.deepEqual(selectionPins(data, space.id, [a, b, c, d]), { action: 'unpin', ids: [a, b, c, d] })
  assert.deepEqual(selectionPins(data, space.id, [a, b, next, today]), {
    action: 'pin',
    ids: [next, today],
  })
  assert.equal(selectionPins(data, space.id, [a, folder, b]), undefined)
  assert.equal(selectionPins(data, 'absent', [a, b]), undefined)
  assert.equal(selectionPins(data, space.id, [a, 'gone']), undefined)
  assert.deepEqual(
    selectedPages(data, [folder, b, nested, c, next]).map((p) => p.url),
    ['https://site.test/b', 'https://site.test/c', 'https://site.test/newer'],
  )
})
