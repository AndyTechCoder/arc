import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isPrivacyKey,
  privacyApproval,
  fillSetting,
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

test('WebRTC grants choose the strictest route and older grants cannot control it', () => {
  const key = 'webRTCIPHandlingPolicy'
  const first = {
    id: 'one',
    grantedAt: 1,
    values: { [key]: 'disable_non_proxied_udp' as const },
    rtcControl: true as const,
  }
  const next = {
    ...first,
    id: 'two',
    grantedAt: 2,
    values: { [key]: 'default_public_interface_only' as const },
  }
  assert.equal(isPrivacyKey(key), true)
  assert.equal(validPrivacyChoice(first), true)
  assert.equal(validPrivacyChoice({ ...first, rtcControl: undefined, searchControl: true }), false)
  assert.equal(validPrivacyChoice({ ...first, values: { [key]: JSON.parse('true') } }), false)
  assert.equal(validPrivacyChoice({ ...first, rtcControl: JSON.parse('1') }), false)
  assert.deepEqual(privacyState({}, [], key), { value: 'default' })
  assert.deepEqual(privacyState({}, [{ ...first, rtcControl: undefined }], key), { value: 'default' })
  assert.deepEqual(privacyState({ rtcPolicy: 'disable_non_proxied_udp' }, [next], key), {
    value: 'disable_non_proxied_udp',
  })
  for (const order of [
    [first, next],
    [next, first],
  ]) {
    assert.deepEqual(privacyState({}, order, key), {
      value: 'disable_non_proxied_udp',
      owner: 'one',
    })
  }
  const latest = { ...next, values: first.values }
  assert.equal(privacyState({}, [latest, first], key).owner, 'two')
  assert.deepEqual(privacyState({}, [next], key), {
    value: 'default_public_interface_only',
    owner: 'two',
  })
})

test('WebRTC privacy controls accept exact Chromium routes without changing boolean settings', () => {
  const key = 'webRTCIPHandlingPolicy'
  for (const value of [
    'default',
    'default_public_and_private_interfaces',
    'default_public_interface_only',
    'disable_non_proxied_udp',
  ]) {
    assert.equal(privacyEdit('set', { value, scope: 'regular_only' }, key), value)
    assert.throws(() => privacyEdit('set', { value }, predict))
  }
  for (const value of [false, true, 'unknown', { value: 'default' }, ['default'], 1, null])
    assert.throws(() => privacyEdit('set', { value }, key), /WebRTC/)
  assert.throws(() => privacyEdit('get', { incognito: true }, key))
  assert.throws(() => privacyEdit('set', { value: 'default', scope: 'incognito_session_only' }, key))
  assert.throws(() => privacyEdit('clear', { value: 'default' }, key))
  assert.equal(privacyEdit('clear', {}, key), undefined)
})

test('autofill approvals cover address and payment preferences independently of passwords or older grants', () => {
  const address = 'autofillAddressEnabled'
  const card = 'autofillCreditCardEnabled'
  assert.equal(fillSetting('addresses'), address)
  assert.equal(fillSetting('cards'), card)
  assert.equal(fillSetting('passwords'), undefined)
  const legacy = {
    id: 'legacy',
    grantedAt: 8,
    values: { [ping]: false },
    rtcControl: true as const,
    searchControl: true as const,
  }
  assert.equal(validPrivacyChoice(legacy), true)
  assert.equal(validPrivacyChoice({ ...legacy, fillControl: JSON.parse('1') }), false)
  const hidden = { ...legacy, values: { [address]: false, [card]: false } }
  assert.equal(validPrivacyChoice(hidden), false)
  const allowed = { ...hidden, fillControl: true as const }
  assert.equal(validPrivacyChoice(allowed), true)
  for (const key of [address, card] as const) {
    assert.equal(privacyApproval(legacy, key), 'autofill controls')
    assert.equal(privacyApproval(allowed, key), undefined)
    assert.deepEqual(privacyState({}, [hidden], key), { value: true })
    assert.deepEqual(privacyState({}, [allowed], key), { value: false, owner: 'legacy' })
    const allow = { ...allowed, id: 'later', grantedAt: 10, values: { [key]: true } }
    assert.deepEqual(privacyState({}, [allowed, allow], key), { value: false, owner: 'legacy' })
    assert.deepEqual(privacyState({ disabledFill: ['addresses', 'cards'] }, [allow], key), {
      value: false,
    })
    assert.equal(validPrivacyChoice({ ...allowed, values: { [key]: JSON.parse('1') } }), false)
    assert.throws(() => privacyEdit('set', { value: 'true' }, key), /boolean/)
    assert.throws(() => privacyEdit('get', { incognito: true }, key), /Incognito/)
  }
  assert.deepEqual(privacyState({ disabledFill: ['addresses'] }, [], card), { value: true })
  assert.deepEqual(privacyState({ disabledFill: ['cards'] }, [], address), { value: true })
})

test('translation controls preserve the Profile choice and require fresh approval on old grants', () => {
  const key = 'translationServiceEnabled'
  const earlier = {
    id: 'existing',
    grantedAt: 1,
    values: { [key]: false },
    searchControl: true as const,
    rtcControl: true as const,
    fillControl: true as const,
  }
  assert.equal(privacyApproval(earlier, key), 'translation controls')
  assert.equal(validPrivacyChoice(earlier), false)
  assert.deepEqual(privacyState({}, [earlier], key), { value: true })
  const block = { ...earlier, translationControl: true as const }
  assert.equal(privacyApproval(block, key), undefined)
  assert.equal(validPrivacyChoice(block), true)
  assert.equal(validPrivacyChoice({ ...block, values: { [key]: JSON.parse('1') } }), false)
  const allow = { ...block, id: 'newer', grantedAt: 2, values: { [key]: true } }
  assert.deepEqual(privacyState({}, [block, allow], key), { value: false, owner: 'existing' })
  assert.deepEqual(privacyState({ translation: { disabled: true } }, [allow], key), { value: false })
  assert.deepEqual(privacyState({}, [], key), { value: true })
  assert.equal(privacyEdit('set', { value: false, scope: 'regular' }, key), false)
  assert.throws(() => privacyEdit('set', { value: 'false' }, key))
  assert.throws(() => privacyEdit('get', { incognito: true }, key))
})

test('referrer access requires its own approval and cannot override an imported opt-out', () => {
  const key = 'referrersEnabled'
  const earlier = {
    id: 'existing',
    grantedAt: 5,
    values: { [key]: false },
    searchControl: true as const,
    rtcControl: true as const,
    fillControl: true as const,
    translationControl: true as const,
  }
  assert.equal(privacyApproval(earlier, key), 'referrer controls')
  assert.equal(validPrivacyChoice(earlier), false)
  assert.deepEqual(privacyState({}, [earlier], key), { value: true })
  const limited = { ...earlier, referrerControl: true as const }
  assert.equal(validPrivacyChoice(limited), true)
  assert.deepEqual(privacyState({}, [limited], key), { value: false, owner: 'existing' })
  assert.deepEqual(privacyState({ referrers: true }, [limited], key), {
    value: false,
    owner: 'existing',
  })
  const permissive = { ...limited, values: { [key]: true } }
  assert.deepEqual(privacyState({ referrers: false }, [permissive], key), { value: false })
  assert.deepEqual(privacyState({ hyperlinkAuditing: false }, [], key), { value: true })
  assert.deepEqual(privacyState({ referrers: false }, [], ping), { value: true })
  assert.throws(() => privacyEdit('set', { value: 'false' }, key))
  assert.throws(() => privacyEdit('get', { incognito: true }, key))
})

test('Do Not Track requires separate approval and an opt-out wins regardless of extension order', () => {
  const key = 'doNotTrackEnabled'
  const earlier = {
    id: 'existing',
    grantedAt: 5,
    values: { [key]: true },
    referrerControl: true as const,
    searchControl: true as const,
    rtcControl: true as const,
    fillControl: true as const,
    translationControl: true as const,
  }
  assert.equal(privacyApproval(earlier, key), 'Do Not Track controls')
  assert.equal(validPrivacyChoice(earlier), false)
  assert.deepEqual(privacyState({}, [earlier], key), { value: false })
  const limited = { ...earlier, doNotTrackControl: true as const }
  assert.equal(validPrivacyChoice(limited), true)
  const other = { ...limited, id: 'other', grantedAt: 10, values: { [key]: false } }
  for (const order of [
    [limited, other],
    [other, limited],
  ]) {
    assert.deepEqual(privacyState({}, order, key), { value: true, owner: 'existing' })
  }
  assert.deepEqual(privacyState({ doNotTrack: true }, [other], key), { value: true })
  assert.deepEqual(privacyState({ doNotTrack: true }, [], key), { value: true })
  assert.deepEqual(privacyState({}, [other], key), { value: false, owner: 'other' })
  assert.deepEqual(privacyState({}, [limited, { ...other, values: limited.values }], key), {
    value: true,
    owner: 'other',
  })
  assert.deepEqual(privacyState({}, [limited], 'referrersEnabled'), { value: true })
  assert.throws(() => privacyEdit('set', { value: 1 }, key))
  assert.throws(() => privacyEdit('clear', { scope: 'incognito_persistent' }, key))
})

test('the legacy autofill preference has independent state and requires the same approval as both categories', () => {
  const key = 'autofillEnabled'
  const earlier = { id: 'existing', grantedAt: 1, values: { [key]: false } }
  assert.equal(isPrivacyKey(key), true)
  assert.equal(privacyApproval(earlier, key), 'autofill controls')
  assert.equal(validPrivacyChoice(earlier), false)
  assert.deepEqual(privacyState({}, [earlier], key), { value: true })
  const approved = { ...earlier, fillControl: true as const }
  assert.equal(validPrivacyChoice(approved), true)
  assert.deepEqual(privacyState({}, [approved], key), { value: false, owner: 'existing' })
  for (const section of ['autofillCreditCardEnabled', 'autofillAddressEnabled'] as const) {
    // Separate controls can be released without clearing the combined setting.
    assert.deepEqual(privacyState({}, [approved], section), { value: true })
  }
  assert.deepEqual(privacyState({ disabledFill: ['addresses', 'cards'] }, [], key), { value: true })
  assert.throws(() => privacyEdit('set', { value: 'false' }, key), /boolean/)
  assert.throws(() => privacyEdit('get', { incognito: true }, key), /Incognito/)
})

test('site autofill preferences require the filling approval and reject malformed changes as one list', () => {
  const key = 'autofillSettings'
  const first = { urlPattern: 'https://[*.]shop.example', blockedTypes: ['payments', 'contact_info'] }
  const value = [first, { urlPattern: '*', blockedTypes: ['identity_docs', 'travel'] }]
  const earlier = { grantedAt: 1, values: { [key]: value } }
  assert.equal(privacyApproval(earlier, key), 'autofill controls')
  assert.equal(validPrivacyChoice(earlier), false)
  const approved = { ...earlier, fillControl: true as const }
  assert.equal(validPrivacyChoice(approved), true)
  assert.deepEqual(privacyEdit('set', { value }, key), value)
  assert.deepEqual(privacyEdit('set', { value: [], scope: 'regular_only' }, key), [])
  assert.equal(privacyEdit('clear', {}, key), undefined)
  assert.throws(() => privacyEdit('clear', { scope: 'incognito_session_only' }, key), /regular Profile/)
  assert.throws(() => privacyEdit('get', { incognito: true }, key), /Incognito/)
  for (const bad of [
    false,
    null,
    {},
    'default',
    Array(1001).fill(first),
    Array(128).fill({
      urlPattern: 'https://shop.example',
      blockedTypes: Array(64).fill('identity_docs'),
    }),
    ...[
      null,
      undefined,
      {},
      { ...first, extra: true },
      { ...first, urlPattern: 'https://*.example' },
      { ...first, urlPattern: 'https://name@shop.example' },
      { ...first, urlPattern: 'https://shop.example/order' },
      { ...first, blockedTypes: [null] },
      { ...first, blockedTypes: ['passwords'] },
      { ...first, blockedTypes: Array(65).fill('all') },
    ].map((item) => [first, item]),
  ]) {
    assert.throws(() => privacyEdit('set', { value: bad }, key), /autofill rule/)
    assert.equal(
      validPrivacyChoice({ ...approved, values: JSON.parse(JSON.stringify({ [key]: bad })) }),
      false,
    )
  }
})
