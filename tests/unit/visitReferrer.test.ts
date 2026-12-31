import test from 'node:test'
import assert from 'node:assert/strict'
import { matchVisitRequest, recordVisitPosition } from '../../src/main/visitReferrer'

const start = 'https://one.example/garden?view=1#coast'
const finish = 'https://two.example/map#mark'
const request = 'https://two.example/map'
const profile = 'Personal'

test('the live referrer is the exact previous visit in this page, including its fragment', () => {
  for (const referrer of ['https://one.example/garden?view=1', 'https://one.example/']) {
    let url = start
    const page = { getURL: () => url }
    assert.equal(recordVisitPosition(page, profile, start, 1), undefined)
    matchVisitRequest(page, profile, request, referrer)
    url = finish
    assert.deepEqual(recordVisitPosition(page, profile, finish, 2), {
      url: finish,
      time: 2,
      fromURL: start,
      fromTime: 1,
    })
    assert.equal(recordVisitPosition(page, profile, finish, 3), undefined)
  }
})

test('no referrer is inferred for an unrelated request, owner change, stale document or missing referrer', () => {
  for (const referrer of [
    '',
    'null',
    'file:///local',
    'https://third.example/',
    'https://one.example/other',
    'https://user@one.example/',
  ]) {
    let url = start
    const page = { getURL: () => url }
    recordVisitPosition(page, profile, start, 10)
    matchVisitRequest(page, profile, request, referrer)
    url = finish
    assert.equal(recordVisitPosition(page, profile, finish, 11), undefined)
  }
  for (const which of [
    'interrupted',
    'wrong site',
    'profile',
    'other tab',
    'stale',
    'tie',
    'changed target',
  ]) {
    let url = start
    const page = { getURL: () => url }
    recordVisitPosition(page, profile, start, 10)
    if (which === 'stale') url = 'https://one.example/feed'
    matchVisitRequest(page, profile, request, 'https://one.example/')
    if (which === 'interrupted') matchVisitRequest(page, profile, request, '')
    if (which === 'wrong site') matchVisitRequest(page, profile, request, 'https://three.example/')
    url = which === 'changed target' ? 'https://two.example/weather' : finish
    const owner = which === 'other tab' ? { getURL: () => url } : page
    assert.equal(
      recordVisitPosition(owner, which === 'profile' ? 'work' : profile, url, which === 'tie' ? 10 : 11),
      undefined,
      which,
    )
  }
})
