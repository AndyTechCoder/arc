import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { signInSites } from '../../src/shared/switchSites'
import { combine, createWorkspace, newProfile, newSpace, openTab } from '../../src/shared/workspace'

test('the switch receipt uses each pin’s home, never a later trip or an address in Today', () => {
  const data = createWorkspace()
  const [first, second] = data.spaces
  const id = first.profileId
  const other = newProfile('Office')
  data.profiles.push(other)
  const space = newSpace('Office', other.id)
  data.spaces.push(space)
  const fav = openTab(data, 'https://Books.Example:443/book/1?q=a#notes', {
    spaceId: first.id,
    zone: 'favorites',
  })
  fav.pages[0].url = 'https://signin.example/continue'
  const pin = (url: string) => openTab(data, url, { spaceId: second.id, zone: 'pinned' })
  pin('https://books.example/duplicate')
  pin('https://books.example:8080/series')
  pin('https://tést.example/reading')
  pin('https://name:secret@example.com/')
  pin('http://books.example/')
  pin('arc://history')
  openTab(data, 'https://visit.example/', { spaceId: first.id, zone: 'today' })
  openTab(data, 'https://work.example/', { spaceId: space.id, zone: 'favorites' })
  assert.deepEqual(
    [...signInSites(data, id).keys()],
    ['https://books.example', 'https://books.example:8080', 'https://xn--tst-bma.example'],
  )
  assert.deepEqual([...signInSites(data, other.id).keys()], ['https://work.example'])
  assert.equal(signInSites(data, 'removed').size, 0)
})

test('opt-in Today origins include split panes, stay within the Profile and never replace pins', () => {
  const data = createWorkspace()
  const [first, second] = data.spaces
  const other = newProfile('Studio')
  data.profiles.push(other)
  const studio = newSpace('Work', other.id)
  data.spaces.push(studio)
  const today = (url: string, spaceId = first.id) => openTab(data, url, { spaceId, zone: 'today' })
  const saved = 'https://read.example'
  const pin = openTab(data, saved + '/home', { spaceId: second.id, zone: 'pinned' })
  pin.pages[0].url = 'https://redirect.example/login?ticket=no'
  today(saved + '/story')
  const board = today('https://day.example:8443/diary?item=1#notes')
  const pane = today('https://déjà.example/story')
  assert.equal(combine(data, board.id, pane.id, 'horizontal', false, first.id), true)
  today('https://day.example:8443/duplicate', second.id)
  today('http://day.example/')
  today('https://name:secret@private.example/')
  today('file:///Users/example')
  today('https://private.example/', studio.id)
  assert.deepEqual([...signInSites(data, first.profileId)], [[saved, 'pinned']])
  assert.deepEqual(
    [...signInSites(data, first.profileId, true)],
    [
      [saved, 'pinned'],
      ['https://day.example:8443', 'today'],
      [new URL('https://déjà.example').origin, 'today'],
    ],
  )
  assert.deepEqual([...signInSites(data, other.id, true)], [['https://private.example', 'today']])
  assert.equal(signInSites(data, 'removed', true).size, 0)
})

test('only selected bookmark origins join the review, after the same Profile’s pins and Today', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const id = space.profileId
  openTab(data, 'https://home.example/a', { spaceId: space.id, zone: 'pinned' })
  openTab(data, 'https://today.example/b', { spaceId: space.id, zone: 'today' })
  const saved = [
    'https://new.example:8443',
    'https://home.example',
    'https://today.example',
    'https://user:pw@private.example',
    'https://path.example/secret',
    'http://unsafe.example',
    'https://query.example?q=private',
    'https://fragment.example#secret',
    'file:///path',
    'https://new.example:8443',
  ]
  const all = signInSites(data, id, true, saved)
  assert.equal(all.get('https://home.example'), 'pinned')
  assert.equal(all.get('https://today.example'), 'today')
  assert.deepEqual(
    [...all].filter(([, source]) => source === 'bookmark'),
    [['https://new.example:8443', 'bookmark']],
  )
  assert.equal(signInSites(data, id).has('https://new.example:8443'), false)
  assert.equal(signInSites(data, 'removed', true, saved).size, 0)
})
