import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebContents } from 'electron'
import { addressIntent, takeAddressIntent, NavigationKinds } from '../../src/main/navigationKinds'

const position = (index: number, path: string, count = index + 1) => ({
  index,
  url: 'https://example.org/' + path,
  count,
})
const blank = () => new NavigationKinds({ index: -1, count: 0 })
const result = (transitionType: string, ...transitionQualifiers: string[]) => ({
  transitionType,
  transitionQualifiers,
})

test('an address belongs to exactly one start in its own tab and can be cancelled before loading', () => {
  const tab = {} as WebContents
  const other = {} as WebContents
  const url = position(0, '').url
  const first = addressIntent(tab, 'https://EXAMPLE.org', 'typed')
  const second = addressIntent(tab, url, 'generated')
  first?.()
  assert.equal(takeAddressIntent(other, url), undefined)
  assert.equal(takeAddressIntent(tab, url), 'generated')
  second?.()
  assert.equal(takeAddressIntent(tab, url), undefined)
  const cancel = addressIntent(tab, url, 'typed')
  cancel?.()
  assert.equal(takeAddressIntent(tab, url), undefined)
  addressIntent(tab, url, 'typed')
  assert.equal(takeAddressIntent(tab, url + 'another'), undefined)
  assert.equal(takeAddressIntent(tab, url), undefined)
  addressIntent(tab, 'https://example.org', 'typed')
  assert.equal(takeAddressIntent(tab, url), 'typed')
  for (const kind of ['reload', 'form_submit', 'link'] as const) {
    addressIntent(tab, url, kind)
    assert.equal(takeAddressIntent(tab, url), undefined)
  }
  addressIntent(tab, 'file:///book.html', 'typed')
  assert.equal(takeAddressIntent(tab, 'file:///book.html'), undefined)
})

test('redirect qualifiers are per trip, a reload changes the entry, and the same URL can have two kinds', () => {
  const trail = blank()
  const at = (index: number, count?: number) => position(index, 'repeat', count)
  const page = { committed: true }
  assert.deepEqual(
    trail.update(at(0), { ...page, intent: 'keyword', redirected: true }),
    result('keyword', 'server_redirect', 'from_address_bar'),
  )
  assert.deepEqual(trail.update(at(1), { ...page, intent: 'auto_bookmark' }), result('auto_bookmark'))
  assert.deepEqual(trail.update(at(0, 2), page), result('keyword', 'forward_back', 'from_address_bar'))
  assert.deepEqual(trail.update(at(0, 2), page), result('reload'))
  assert.deepEqual(trail.update(at(1), page), result('auto_bookmark', 'forward_back'))
  assert.deepEqual(trail.update(at(0, 2), page), result('reload', 'forward_back'))
})

test('replacing the last forward entry cannot inherit a typed visit or a traversal flag', () => {
  const trail = blank()
  const page = { committed: true }
  const typed = { ...page, intent: 'typed' } as const
  trail.update(position(0, 'one'), typed)
  trail.update(position(1, 'two'), typed)
  trail.update(position(0, 'one', 2), page)
  assert.deepEqual(trail.update(position(1, 'different'), page), result('link'))
  trail.update(position(0, 'one', 2), page)
  assert.deepEqual(trail.update(position(1, 'different'), typed), result('typed', 'from_address_bar'))
  assert.deepEqual(trail.update(position(1, 'different#one'), { committed: false }), result('link'))
  assert.deepEqual(
    trail.update(position(0, 'one', 2), { committed: false }),
    result('typed', 'forward_back', 'from_address_bar'),
  )
  assert.deepEqual(
    trail.update(position(1, 'different#one'), { committed: false }),
    result('typed', 'forward_back', 'from_address_bar'),
  )
})

test('rolling off the oldest page shifts the remaining entries only when the old tail moved', () => {
  const trail = blank()
  const page = { committed: true }
  trail.update(position(0, 'one'), page)
  trail.update(position(1, 'two'), { ...page, intent: 'typed' })
  trail.update(position(2, 'three'), { ...page, intent: 'generated' })
  const urlAt = (i: number) => position(i, ['two', 'three', 'four'][i]).url
  trail.update(position(2, 'four'), { ...page, urlAt })
  trail.update(position(2, 'changed'), { committed: false, urlAt })
  assert.deepEqual(
    trail.update(position(1, 'three', 3), page),
    result('generated', 'forward_back', 'from_address_bar'),
  )
  assert.deepEqual(
    trail.update(position(0, 'two', 3), page),
    result('typed', 'forward_back', 'from_address_bar'),
  )
})

test('forgetting an address shifts the other positions, clearing all history discards remembered kinds', () => {
  const trail = blank()
  const page = { committed: true }
  trail.update(position(0, 'one'), page)
  trail.update(position(1, 'two'), { ...page, intent: 'generated' })
  trail.update(position(2, 'three'), { ...page, intent: 'typed' })
  trail.forget(0)
  assert.deepEqual(
    trail.update(position(0, 'two', 2), page),
    result('generated', 'forward_back', 'from_address_bar'),
  )
  trail.forget(0)
  assert.deepEqual(
    trail.update(position(1, 'three'), page),
    result('typed', 'forward_back', 'from_address_bar'),
  )
  assert.deepEqual(trail.update(position(0, 'two', 2), page), result('link', 'forward_back'))
  trail.forget()
  assert.deepEqual(trail.update(position(0, 'two'), page), result('link'))
  assert.deepEqual(trail.update(position(1, 'three'), page), result('link'))
  assert.deepEqual(trail.update({ index: -1, count: 0 }, page), result('link'))
  assert.deepEqual(trail.update(position(0, 'two'), page), result('link'))
})

test('a replaced fragment changes the next event, while traversal restores its original typed entry', () => {
  const trail = blank()
  const inPage = { committed: false }
  trail.update(position(0, 'first'), { committed: true, intent: 'typed' })
  assert.deepEqual(
    trail.update(position(0, 'first#new'), { ...inPage, intent: 'client_redirect' }),
    result('link', 'client_redirect'),
  )
  assert.deepEqual(trail.update(position(0, 'first#newer'), inPage), result('link', 'client_redirect'))
  assert.deepEqual(trail.update(position(1, 'first#last'), inPage), result('link', 'client_redirect'))
  assert.deepEqual(
    trail.update(position(0, 'first#newer', 2), inPage),
    result('typed', 'forward_back', 'from_address_bar'),
  )
  assert.deepEqual(
    trail.update(position(1, 'first#last'), inPage),
    result('link', 'client_redirect', 'forward_back'),
  )
  assert.deepEqual(
    trail.update(position(2, 'first#link'), { ...inPage, intent: 'link' }),
    result('link'),
  )
  assert.deepEqual(trail.update(position(3, 'first#now'), inPage), result('link'))
})

test('form submissions and client redirects survive traversal, their server redirects stay on arrival', () => {
  const trail = blank()
  const page = { committed: true }
  assert.deepEqual(
    trail.update(position(0, 'result'), { ...page, intent: 'form_submit', redirected: true }),
    result('form_submit', 'server_redirect'),
  )
  assert.deepEqual(
    trail.update(position(1, 'again'), { ...page, intent: 'client_redirect', redirected: true }),
    result('link', 'client_redirect', 'server_redirect'),
  )
  assert.deepEqual(trail.update(position(0, 'result', 2), page), result('form_submit', 'forward_back'))
  assert.deepEqual(
    trail.update(position(1, 'again'), page),
    result('link', 'client_redirect', 'forward_back'),
  )
  assert.deepEqual(trail.update(position(1, 'again'), page), result('reload'))
  assert.deepEqual(trail.update(position(0, 'result', 2), page), result('form_submit', 'forward_back'))
  assert.deepEqual(trail.update(position(1, 'again'), { ...page, intent: 'link' }), result('link'))
})

test('only the committed address supplies labels to stored visits, and returning does not earn typed credit', () => {
  const trail = blank()
  const page = { committed: true }
  const typed = position(0, 'typed')
  const form = position(1, 'result')
  trail.update(typed, { ...page, intent: 'typed' })
  assert.equal(trail.visit(typed.url)?.transition, 'typed')
  assert.equal(trail.visit(typed.url)?.attribution, undefined)
  assert.equal(trail.visit(form.url), undefined)
  trail.update(form, { ...page, intent: 'form_submit' })
  assert.equal(trail.visit(typed.url), undefined)
  assert.equal(trail.visit(form.url)?.transition, 'form_submit')
  trail.update({ ...typed, count: 2 }, page)
  assert.deepEqual(trail.visit(typed.url), {
    transition: 'typed',
    attribution: { indirect: true, typedCredit: false },
  })
  trail.forget(0)
  assert.equal(trail.visit(typed.url), undefined)
  trail.update(form, page)
  assert.equal(trail.visit(form.url)?.attribution?.indirect, true)
  trail.forget()
  assert.equal(trail.visit(form.url), undefined)
})

test('a session restores the whole saved stack as reloads and does not invent an address choice', () => {
  const trail = blank()
  const page = { committed: true }
  const a = position(0, 'first', 3)
  const b = position(1, 'second', 3)
  const c = position(2, 'third', 3)
  trail.restore([a, b, c], 1)
  assert.equal(trail.visit(b.url), undefined)
  assert.deepEqual(trail.update(b, page), result('reload'))
  assert.deepEqual(trail.update(a, page), result('reload', 'forward_back'))
  assert.deepEqual(trail.update(c, page), result('reload', 'forward_back'))
  assert.deepEqual(trail.update(a, page), result('reload', 'forward_back'))
  assert.deepEqual(
    trail.update(position(1, 'fourth'), { ...page, intent: 'typed' }),
    result('typed', 'from_address_bar'),
  )
  trail.restore([a], 0)
  assert.deepEqual(trail.update(position(0, 'first'), page), result('reload'))
  assert.deepEqual(trail.update(position(1, 'fourth'), page), result('link'))
})

test('a joint history slot keeps the enclosing address kind across child changes', () => {
  const trail = blank()
  const url = position(0, 'first')
  trail.update(url, { committed: true, intent: 'typed' })
  const initial = trail.visit(url.url)
  assert.equal(trail.child(url, 8, 'https://frame.test/one'), 'auto_subframe')
  assert.equal(trail.child(position(1, 'first'), 8, 'https://frame.test/two'), 'manual_subframe')
  assert.equal(trail.child(position(1, 'first'), 8, 'https://frame.test/other'), 'auto_subframe')
  assert.equal(trail.child(position(0, 'first', 2), 8, 'https://frame.test/one'), 'auto_subframe')
  assert.equal(trail.child(position(1, 'first'), 8, 'https://frame.test/other'), 'auto_subframe')
  assert.equal(trail.child(position(0, 'first', 2), 8, 'https://frame.test/one'), 'auto_subframe')
  assert.equal(trail.child(position(1, 'first'), 12, 'https://frame.test/other'), 'manual_subframe')
  assert.deepEqual(trail.visit(url.url), initial)
  assert.equal(trail.visit('https://frame.test/other'), undefined)
  trail.update(position(2, 'second'), { committed: true })
  assert.deepEqual(
    trail.update(position(1, 'first', 3), { committed: true }),
    result('typed', 'forward_back', 'from_address_bar'),
  )
})

test('a fresh push at a duplicate forward address starts its own entry', () => {
  for (const committed of [false, true]) {
    const trail = blank()
    const first = position(0, 'start')
    const second = position(1, 'other')
    trail.update(first, { committed: true, intent: 'typed' })
    trail.update(second, { committed: true, intent: 'generated' })
    trail.update({ ...first, count: 2 }, { committed: true })
    assert.deepEqual(trail.update(second, { committed, push: true }), result('link'))
    assert.deepEqual(trail.visit(second.url), { transition: 'link', attribution: undefined })
    trail.update({ ...first, count: 2 }, { committed })
    assert.deepEqual(trail.update(second, { committed }), result('link', 'forward_back'))
  }
})

test('pushing identical addresses at capacity shifts their visit types one slot at a time', () => {
  const trail = blank()
  const at = (index: number, count?: number) => position(index, 'repeat', count)
  const page = { committed: true }
  trail.update(at(0), { ...page, intent: 'keyword' })
  trail.update(at(1), { ...page, intent: 'generated' })
  trail.update(at(2), { ...page, intent: 'typed' })
  assert.equal(trail.takeEviction(), false)
  assert.deepEqual(trail.update(at(2), { committed: false, push: true }), result('link'))
  assert.equal(trail.takeEviction(), true)
  assert.equal(trail.takeEviction(), false)
  assert.deepEqual(trail.update(at(1, 3), page), result('typed', 'forward_back', 'from_address_bar'))
  assert.deepEqual(trail.update(at(0, 3), page), result('generated', 'forward_back', 'from_address_bar'))
  assert.deepEqual(trail.update(at(2), page), result('link', 'forward_back'))
})
