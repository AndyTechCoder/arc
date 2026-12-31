import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isPrivacyKey,
  validPrivacyChoice,
  privacyDetails,
  privacyEdit,
  privacyState,
} from '../../src/shared/extensionPrivacy'

const ping = 'hyperlinkAuditingEnabled'
const predict = 'networkPredictionEnabled'

test('privacy controls preserve Profile levels and report changes to the right owner', () => {
  const base = { preloadPages: 'extended' as const }
  assert.deepEqual(privacyState({}, [], ping), { value: true })
  assert.deepEqual(privacyState({}, [], predict), { value: false })
  for (const preloadPages of ['off', 'standard', 'extended'] as const) {
    const status = privacyState({ preloadPages }, [], predict)
    assert.deepEqual(privacyDetails(status, 'a'), {
      value: preloadPages !== 'off',
      levelOfControl: 'controllable_by_this_extension',
    })
  }
  const first = { id: 'a', grantedAt: 5, values: { [predict]: false, [ping]: true } }
  const second = { id: 'b', grantedAt: 10, values: { [predict]: false, [ping]: false } }
  assert.deepEqual(privacyState(base, [second, first], ping), { value: false, owner: 'b' })
  const result = privacyState(base, [second, first], predict)
  assert.deepEqual(privacyDetails(result, 'b'), {
    value: false,
    levelOfControl: 'controlled_by_this_extension',
  })
  assert.deepEqual(privacyDetails(result, 'a'), {
    value: false,
    levelOfControl: 'controlled_by_other_extensions',
  })
  assert.deepEqual(privacyState(base, [first], predict), { value: false, owner: 'a' })
  assert.deepEqual(privacyState(base, [], predict), { value: true })
  assert.deepEqual(privacyState(base, [first], ping), { value: true, owner: 'a' })
  assert.deepEqual(privacyState({ hyperlinkAuditing: false }, [first], ping), { value: false })
  assert.deepEqual(privacyState(base, [second, { ...first, grantedAt: 15 }], ping), {
    value: false,
    owner: 'b',
  })
  assert.deepEqual(base, { preloadPages: 'extended' })
})

test('privacy settings validate regular scopes, boolean choices and exact saved keys', () => {
  assert.equal(privacyEdit('get', { incognito: false }), undefined)
  assert.equal(privacyEdit('set', { scope: 'regular', value: true }), true)
  assert.equal(privacyEdit('set', { scope: 'regular_only', value: false }), false)
  assert.equal(privacyEdit('clear', {}), undefined)
  assert.equal(isPrivacyKey('constructor'), false)
  assert.equal(validPrivacyChoice({ grantedAt: 2, values: { [ping]: true, [predict]: false } }), true)
  for (const bad of [
    { a: true },
    { [ping]: 'yes' },
    [true],
    undefined,
    null,
    JSON.parse('{"__proto__":false}'),
  ]) {
    assert.equal(validPrivacyChoice({ grantedAt: 2, values: bad }), false)
  }
  assert.equal(validPrivacyChoice({ grantedAt: NaN, values: {} }), false)
  for (const bad of [
    null,
    1,
    [],
    {},
    { value: 0 },
    { value: null },
    { value: 'false' },
    { value: true, scope: 'incognito_session_only' },
    { value: true, incognito: false },
  ])
    assert.throws(() => privacyEdit('set', bad))
  for (const incognito of [true, 'false', null, 0])
    assert.throws(() => privacyEdit('get', { incognito }))
  for (const bad of [
    { scope: 'incognito_persistent' },
    { scope: null },
    { value: false },
    { incognito: true },
  ])
    assert.throws(() => privacyEdit('clear', bad))
})

test('online suggestions stay opt-in and an older grant covers only the two settings it named', () => {
  const suggest = 'searchSuggestEnabled'
  const earlier = { grantedAt: 1, values: { [ping]: false } }
  const limits = {
    searchControl: true as const,
    grantedAt: 4,
    values: { [suggest]: false },
    id: 'first',
  }
  assert.equal(isPrivacyKey(suggest), true)
  assert.equal(validPrivacyChoice(earlier), true)
  assert.equal(validPrivacyChoice({ ...earlier, values: limits.values }), false)
  assert.equal(validPrivacyChoice(limits), true)
  assert.equal(validPrivacyChoice({ ...limits, searchControl: JSON.parse('1') }), false)
  assert.deepEqual(privacyState({}, [], suggest), { value: false })
  const allow = { ...limits, id: 'second', grantedAt: 5, values: { [suggest]: true } }
  assert.deepEqual(privacyState({ suggest: false }, [allow], suggest), { value: false })
  assert.deepEqual(privacyState({ suggest: true }, [allow, limits], suggest), {
    value: false,
    owner: 'first',
  })
  assert.deepEqual(privacyState({ suggest: true }, [allow], suggest), { value: true, owner: 'second' })
  assert.deepEqual(privacyState({ suggest: true }, [], suggest), { value: true })
})
