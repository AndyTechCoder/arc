import test from 'node:test'
import { strict as assert } from 'node:assert'
import {
  ExtensionMenuItems,
  menuMatchesURL,
  menuText,
  type MenuSite,
} from '../../src/main/extensionMenuItems'

const page = {
  pageURL: 'https://example.test/mail',
  frameURL: '',
  frameId: 0,
  linkURL: '',
  srcURL: '',
  selectionText: '',
  isEditable: false,
  mediaType: 'none',
} satisfies MenuSite

test('context menu URL patterns use the apex, exact host, wildcard path, query and correct target', () => {
  const pattern = ['*://*.example.test/page/*/result?q=*']
  for (const host of ['example.test', 'two.levels.example.test']) {
    assert(menuMatchesURL(pattern, 'https://' + host + ':8080/page/1/result?q=post#read'))
  }
  assert(!menuMatchesURL(pattern, 'https://notexample.test/page/1/result?q=post'))
  assert(!menuMatchesURL(pattern, 'https://example.test/page/1/result#?q=post'))
  assert(!menuMatchesURL(['https://example.test/a*a'], 'https://example.test/a'))
  assert(menuMatchesURL(['https://example.test/*[x]*'], 'https://example.test/[x]/'))
  const items = new ExtensionMenuItems()
  const site = {
    ...page,
    mediaType: 'image' as const,
    linkURL: 'http://example.test/news',
    srcURL: 'https://cdn.test/photo.jpg',
  }
  items.change('create', 'page', { title: 'Plain page' })
  items.change('create', 'link', {
    title: 'Copy story',
    contexts: ['link'],
    targetUrlPatterns: ['*://*.example.test/*'],
  })
  items.change('create', 'bad', {
    title: 'Other link',
    contexts: ['link'],
    targetUrlPatterns: ['*://cdn.test/*'],
  })
  items.change('create', 'photo', {
    title: 'Save photo',
    contexts: ['image'],
    targetUrlPatterns: ['https://cdn.test/*'],
  })
  assert.deepEqual(
    items.tree(site).map((b) => b.item.id),
    ['link', 'photo'],
  )
  assert.deepEqual(
    items.tree(page).map((b) => b.item.id),
    ['page'],
  )
  assert.deepEqual(items.tree({ ...page, isEditable: true }), [])
})

test('a change can hide a tree, move a child and replace its title without accepting stale clicks or cycles', () => {
  const items = new ExtensionMenuItems()
  items.change('create', 0, { title: 'Save', contexts: ['all'] })
  items.change('create', 'one', { title: 'Original', parentId: 0 })
  items.change('create', 'two', { title: 'Second', parentId: 'one' })
  const initial = items.tree(page)[0].children[0]
  assert.equal(initial.children[0].item.title, 'Second')
  assert.throws(() => items.change('update', 0, { parentId: 'two', title: 'ignored' }))
  assert.throws(() => items.change('update', 'one', { type: 'checkbox' }))
  assert.throws(() => items.change('create', 'one', { title: 'Duplicate' }))
  assert.throws(() => items.change('update', 'one', { documentUrlPatterns: ['('] }))
  assert.equal(items.tree(page)[0].item.title, 'Save')
  items.change('update', 'two', { title: 'Moved', parentId: 0 })
  assert.equal(items.click(initial.children[0].item, page), undefined)
  items.change('update', 0, { visible: false })
  assert.deepEqual(items.tree(page), [])
  items.change('update', 0, { visible: true })
  const moved = items.tree(page)[0].children[1].item
  assert.equal(moved.title, 'Moved')
  assert.equal(items.click(moved, page)?.parentMenuItemId, 0)
  items.change('remove', 0)
  assert.equal(items.click(moved, page), undefined)
  assert.throws(() => items.change('update', 'two', { enabled: true }))
  assert.deepEqual(items.tree(page), [])
})

test('radio sets stop at a separator and checkbox events keep the exact clicked document and selection', () => {
  const items = new ExtensionMenuItems()
  for (const id of ['a', 'b', 'c', 'd']) {
    if (id === 'c') items.change('create', 'middle', { type: 'separator', contexts: ['all'] })
    items.change('create', id, { type: 'radio', title: id, contexts: ['all'] })
  }
  const enabled = () =>
    items
      .tree(page)
      .filter((b) => b.item.checked)
      .map((b) => b.item.id)
  assert.deepEqual(enabled(), ['a', 'c'])
  const click = items.click(items.tree(page)[1].item, page)!
  assert.equal(click.wasChecked, false)
  assert.equal(click.checked, true)
  assert.deepEqual(enabled(), ['b', 'c'])
  items.change('update', 'd', { checked: true })
  assert.deepEqual(enabled(), ['b', 'd'])
  items.change('remove', 'b')
  assert.deepEqual(enabled(), ['a', 'd'])
  items.change('create', 'check', {
    type: 'checkbox',
    title: 'Look up %s',
    contexts: 'selection',
    documentUrlPatterns: ['https://sub.test/*'],
  })
  assert.equal(items.tree({ ...page, selectionText: 'Text' }).length, 4)
  const frame = { ...page, selectionText: 'R & D', frameId: 9, frameURL: 'https://sub.test/report' }
  const check = items.tree(frame).at(-1)!.item
  assert.deepEqual(items.click(check, frame), {
    menuItemId: 'check',
    selectionText: 'R & D',
    frameId: 9,
    frameUrl: frame.frameURL,
    pageUrl: page.pageURL,
    checked: true,
    wasChecked: false,
    editable: false,
  })
  assert.equal(items.click(check, frame)?.checked, false)
  assert.equal(menuText(check.title, frame.selectionText), 'Look up R && D')
  items.change('update', 'check', { enabled: false })
  assert.equal(items.click(items.tree(frame).at(-1)!.item, frame), undefined)
})

test('action menus stop at six top-level rows, independent of submenus and invisible items', () => {
  const items = new ExtensionMenuItems()
  for (let n = 0; n < 10; n++) {
    items.change('create', n, { contexts: ['action'], title: 'Action ' + n, visible: n !== 1 })
    items.change('create', 'sub' + n, { contexts: ['action'], title: 'Child ' + n, parentId: n })
  }
  assert.deepEqual(
    items.tree('action').map((row) => row.item.id),
    [0, 2, 3, 4, 5, 6],
  )
  assert.equal(items.tree('action')[0].children[0].item.id, 'sub0')
  items.change('removeAll')
  assert.deepEqual(items.tree('action'), [])
})

test('nested groups restore parent-first with hidden entries and changing a parent respects the depth bound', () => {
  const items = new ExtensionMenuItems()
  items.change('create', 0, { title: 'Nested' })
  for (let id = 1; id < 16; id++)
    items.change('create', id, { parentId: id - 1, title: 'Hidden', visible: false })
  items.change('create', 'extra', { title: 'Another' })
  assert.throws(() => items.change('update', 0, { parentId: 'extra' }))
  assert.throws(() => items.change('create', 16, { parentId: 15, title: 'Excess' }))
  items.change('update', 1, { parentId: 'extra' })
  const saved = items.snapshot()
  assert.equal(saved[1].id, 'extra')
  assert.deepEqual(ExtensionMenuItems.restore(saved).snapshot(), saved)
  assert.deepEqual(ExtensionMenuItems.restore([...saved, saved[0]]).snapshot(), [])
  items.change('remove', 'extra')
  assert.equal(items.snapshot().length, 1)
})

test('extension menu substitutions use the same intact selection as Search and Look Up', () => {
  const leading = 'A'.repeat(48)
  assert.equal(menuText('Open %s', leading + '🪐 test'), 'Open ' + leading + '…')
  assert.equal(menuText('Search %s', 'R & D'), 'Search R && D')
})
