import test from 'node:test'
import assert from 'node:assert/strict'
import { selectionLanguage } from '../../src/shared/selectionLanguage'
import {
  languages,
  languageCode,
  languageName,
  targetLanguage,
  translationRoute,
  translationPolicy,
  resetTranslationRules,
  setTranslationRule,
  type TranslationRules,
} from '../../src/shared/languages'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { createWorkspace } from '../../src/shared/workspace'
import { separateWorkspace } from '../../src/shared/standalone'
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

test('never rules take precedence, each pair needs approval and resetting keeps the target', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  profile.translation = { target: 'es', suggestions: { fr: 'en', ja: 'fr' } }
  function decision(code: string, host = 'journal.example') {
    return translationPolicy(data.settings, profile, code, host, 'it')
  }
  assert.deepEqual(decision('fr'), { target: 'es', automatic: false })
  assert.equal(decision('es'), undefined)
  setTranslationRule(profile, 'fr', 'automatic', 'en')
  assert.deepEqual(profile.translation.suggestions, { ja: 'fr' })
  assert.deepEqual(decision('fr'), { target: 'en', automatic: true })
  setTranslationRule(profile, 'de', 'automatic')
  setTranslationRule(profile, 'fr', 'never')
  assert.deepEqual(decision('de'), { target: 'es', automatic: true })
  assert.equal(decision('fr'), undefined)
  assert.equal(profile.translation.automatic?.fr, undefined)
  profile.translation.sites = ['journal.example']
  assert.equal(decision('de'), undefined)
  data.settings.translateNeverHosts = ['mail.example']
  assert.equal(decision('de', 'mail.example'), undefined)
  assert.equal(decision('de', 'www.journal.example')?.automatic, true)
  setTranslationRule(profile, 'tr', 'automatic', 'tr')
  setTranslationRule(profile, 'xx', 'automatic')
  setTranslationRule(profile, 'zh-Hans', 'automatic', 'xx')
  assert.deepEqual(profile.translation.automatic, { de: '' })
  const temporary = separateWorkspace(data, 'incognito').profiles[0]
  assert.equal(temporary.translation?.automatic, undefined)
  assert.equal(temporary.translation?.suggestions, undefined)
  assert.deepEqual(temporary.translation?.never, ['fr'])
  assert.deepEqual(temporary.translation?.sites, ['journal.example'])
  assert.equal(temporary.translation?.target, 'es')
  setTranslationRule(profile, 'fr', 'automatic')
  assert.equal(decision('fr', 'other.example')?.automatic, true)
  setTranslationRule(profile, 'fr', 'ask')
  assert.equal(decision('fr', 'other.example')?.automatic, false)
  profile.translation.disabled = true
  assert.equal(decision('fr', 'other.example'), undefined)
  resetTranslationRules(profile)
  assert.deepEqual(profile.translation, { target: 'es', disabled: true })
})

test('Chromium translation preferences accept known pairs and unambiguous exact hosts only', () => {
  const read = (input: Record<string, unknown>): TranslationRules | undefined =>
    profilePreferences(input, {}).changes.translation
  assert.deepEqual(
    read({
      translate: { enabled: false },
      translate_recent_target: 'iw',
      translate_blocked_languages: ['de', 'DE', 'bad', 1, 'zh_Hant', 'es-private', 'fr-xxxx'],
      translate_site_blocklist_with_time: {
        'Pages.Example': '1',
        'user@host': '',
        'host:123': '',
        '*.example': '',
        'not a host': 42,
      },
      translate_site_blocklist: ['ignored.example'],
      translate_allowlists: {
        fr: 'en',
        it: 'fr-CA',
        de: 'en',
        'zh-TW': 'it',
        ja: 'ja',
        'fr-x-web': 'es',
        'en-US': 'de',
        'en-CA': 'es',
        pt: 'fr-XSS',
        nl: {},
      },
    }),
    {
      disabled: true,
      target: 'he',
      never: ['de', 'zh-Hant'],
      sites: ['pages.example'],
      suggestions: { fr: 'en', it: 'fr' },
    },
  )
  assert.deepEqual(read({ translate_site_blocklist: ['old.example'] }), { sites: ['old.example'] })
  assert.equal(
    read({
      translate: { enabled: 'false' },
      translate_site_blocklist_with_time: {},
      translate_site_blocklist: ['old.example'],
      translate_recent_target: 'en-us-x-local',
      translate_allowlists: { fr: 'fr-CA' },
    }),
    undefined,
  )
})

test('selected language follows the highlighted passage with the displayed language as a fallback', () => {
  assert.equal(selectionLanguage('La vie est belle.', 'en'), 'fr')
  assert.equal(selectionLanguage('Wie geht es dir?', 'zh-Hant'), 'de')
  assert.equal(selectionLanguage('こんにちは', 'fr'), 'ja')
  assert.equal(selectionLanguage('2025', 'fr-FR'), 'fr')
  assert.equal(selectionLanguage('2025'), undefined)
  assert.equal(selectionLanguage('Life is beautiful.', 'en-US'), 'en')
})
