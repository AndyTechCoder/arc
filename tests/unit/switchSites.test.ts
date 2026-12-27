import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { pinnedOrigins } from '../../src/shared/switchSites'
import { createWorkspace, newProfile, newSpace, openTab } from '../../src/shared/workspace'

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
    [...pinnedOrigins(data, id)],
    ['https://books.example', 'https://books.example:8080', 'https://xn--tst-bma.example'],
  )
  assert.deepEqual([...pinnedOrigins(data, other.id)], ['https://work.example'])
  assert.equal(pinnedOrigins(data, 'removed').size, 0)
})
