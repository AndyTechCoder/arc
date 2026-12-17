import test from 'node:test'
import assert from 'node:assert/strict'
import {
  languages,
  languageCode,
  languageName,
  targetLanguage,
  translationRoute,
} from '../../src/shared/languages'
import models from '../../src/main/translation-models.json' with { type: 'json' }

test('target language uses saved preferences, system locale and the Chinese writing system', () => {
  assert.equal(languageCode('zh-TW'), 'zh-Hant')
  assert.equal(languageCode('zh_CN'), 'zh-Hans')
  assert.equal(languageCode('fr-CA'), 'fr')
  assert.equal(languageCode('xx-not-sure'), undefined)
  assert.equal(languageCode('javascript:alert(1)'), undefined)
  assert.equal(targetLanguage({ translateTarget: 'el' }, 'en-US'), 'el')
  assert.equal(targetLanguage({ translateTarget: '' }, 'uk-UA'), 'uk')
  assert.equal(targetLanguage({ translateTarget: '' }, 'xx'), 'en')
  assert.deepEqual(translationRoute('de', 'fr'), [
    { from: 'de', to: 'en' },
    { from: 'en', to: 'fr' },
  ])
  assert.deepEqual(translationRoute('fr', 'fr'), [])
  assert.deepEqual(translationRoute('__proto__', 'fr'), [])
})
test('each language has an integrity-pinned route to every other language', () => {
  assert.equal(languages.length, 58)
  for (const from of languages) {
    assert.ok(languageName(from))
    for (const to of languages) {
      const route = translationRoute(from, to)
      assert.equal(route.length, from === to ? 0 : from === 'en' || to === 'en' ? 1 : 2)
      for (const pair of route) {
        const key = pair.from + '>' + pair.to
        assert.ok(Object.hasOwn(models, key))
      }
    }
  }
  for (const record of Object.values(models)) {
    assert.match(record.version, /^\d+\.\d+(?:a1)?$/)
    assert.ok([3, 4].includes(record.files.length))
    for (const file of record.files) {
      assert.match(file.path, /^models\/[\w-]+\/[\w.-]+\/exported\/[\w.-]+\.(bin|spm)\.gz$/)
      assert.ok(!file.path.includes('..'))
      assert.match(file.hash, /^[0-9a-f]{64}$/)
      assert.ok(file.size > 0 && file.size <= 67_108_864)
    }
  }
})
