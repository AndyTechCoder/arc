import test from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { documentDefaults, fallbackEncoding, fallbackEncodings } from '../../src/shared/pageDefaults'

test('the fallback list accepts web aliases and rejects unsafe or malformed labels at both boundaries', () => {
  for (const name of fallbackEncodings) assert.equal(fallbackEncoding(name), name)
  assert.equal(fallbackEncoding(' latin1 '), 'windows-1252')
  assert.equal(fallbackEncoding('sJiS'), 'shift_jis')
  assert.equal(fallbackEncoding('UTF8'), 'utf-8')
  for (const label of [
    true,
    1,
    null,
    {},
    ['ascii'],
    '',
    '  ',
    'utf-16',
    'UTF-16LE',
    'utf-7',
    'iso-2022-jp',
    'x-user-defined',
    'replacement',
    'utf-8\n',
    '\u0000utf8',
    'utf-8; base64',
    ' '.repeat(64) + 'UTF-8',
  ]) {
    assert.equal(fallbackEncoding(label), undefined)
    const { changes } = profilePreferences({ intl: { charset_default: label } }, {})
    assert.equal(changes.defaultEncoding, undefined)
    assert.deepEqual(documentDefaults({ defaultEncoding: label as never }), {})
  }
})

test('the importer restores only an explicit 3D block, independent of language order or GPU support', () => {
  const { changes, count } = profilePreferences(
    { disable_3d_apis: true, intl: { charset_default: 'ISO-8859-1' } },
    {},
  )
  assert.deepEqual(changes, { disableWebGL: true, defaultEncoding: 'windows-1252' })
  assert.deepEqual(documentDefaults(changes), { webgl: false, defaultEncoding: 'windows-1252' })
  assert.equal(count, 2)
  for (const flag of [false, null, 1, 'true', [], {}]) {
    const result = profilePreferences({ disable_3d_apis: flag, intl: { charset_default: 'bad' } }, {})
    assert.equal(result.changes.disableWebGL, undefined)
    assert.deepEqual(documentDefaults({ disableWebGL: flag as never }), {})
    assert.equal(result.count, 0)
  }
  assert.deepEqual(documentDefaults(undefined), {})
})

test('Switch reads only selected site requests, independently of eligibility or a DNT choice', () => {
  const read = (universal_optout: unknown, enable_do_not_track?: unknown) => {
    const { changes } = profilePreferences({ universal_optout, enable_do_not_track }, {})
    return [changes.globalPrivacyControl, changes.doNotTrack]
  }
  assert.deepEqual(read({ enabled: true, eligible: false }), [true, undefined])
  assert.deepEqual(read({ enabled: true }, true), [true, true])
  assert.deepEqual(read({ eligible: true }, true), [undefined, true])
  for (const other of [{ enabled: false }, { enabled: 1 }, { enabled: 'true' }, true, 1, undefined])
    assert.deepEqual(read(other, 'true'), [undefined, undefined])
})

test('Switch retains an explicit hyperlink auditing opt-out without treating false-like values as consent', () => {
  const read = (enable_a_ping: unknown) => profilePreferences({ enable_a_ping }, {})
  const disabled = read(false)
  assert.equal(disabled.changes.hyperlinkAuditing, false)
  assert.equal(disabled.count, 1)
  for (const item of [true, 'false', 0, 1, null, undefined, {}, []]) {
    const result = read(item)
    assert.equal(result.changes.hyperlinkAuditing, undefined)
    assert.equal(result.count, 0)
  }
})

test('Switch keeps an explicit opt-out from sending referrers separately from auditing or DNT', () => {
  const read = (enable_referrers: unknown) => profilePreferences({ enable_referrers }, {})
  const disabled = read(false)
  assert.equal(disabled.changes.referrers, false)
  assert.equal(disabled.changes.hyperlinkAuditing, undefined)
  assert.equal(disabled.changes.doNotTrack, undefined)
  assert.equal(disabled.count, 1)
  for (const item of [true, 'false', 0, 1, null, undefined, {}, []]) {
    const result = read(item)
    assert.equal(result.changes.referrers, undefined)
    assert.equal(result.count, 0)
  }
})

test('Switch understands the three restrictive Chromium WebRTC policies without guessing', () => {
  const read = (ip_handling_policy: unknown) =>
    profilePreferences({ webrtc: { ip_handling_policy } }, {})
  for (const policy of [
    'default_public_and_private_interfaces',
    'default_public_interface_only',
    'disable_non_proxied_udp',
  ]) {
    const prefs = read(policy)
    assert.equal(prefs.changes.rtcPolicy, policy)
    assert.equal(prefs.count, 1)
  }
  for (const invalid of ['default', 'ALL', ' disable_non_proxied_udp', false, null, {}, [], 1]) {
    const prefs = read(invalid)
    assert.equal(prefs.changes.rtcPolicy, undefined)
    assert.equal(prefs.count, 0)
  }
})
