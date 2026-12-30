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
