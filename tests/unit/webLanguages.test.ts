import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import {
  languageOrder,
  networkLanguages,
  preferredLanguages,
  webLanguages,
} from '../../src/shared/webLanguages'
import { createWorkspace } from '../../src/shared/workspace'
import { separateWorkspace } from '../../src/shared/standalone'

test('language choices come only from supported website languages', () => {
  assert.equal(webLanguages.length, 183)
  assert.deepEqual(languageOrder(webLanguages), webLanguages)
  for (const tag of webLanguages) assert.ok(new Intl.DisplayNames(tag, { type: 'language' }).of(tag))
  assert.deepEqual(languageOrder('fr_ca, FR-CA, fr,ES-419, iw, tl'), [
    'fr-CA',
    'fr',
    'es-419',
    'he',
    'fil',
  ])
  assert.deepEqual(
    languageOrder(['*', {}, 'fr-CA; q=1', 'fr-CA\r\nX:S', 'en-XA', 'ko-x-test', 'zh-HK']),
    ['zh-HK'],
  )
  assert.deepEqual(preferredLanguages([], 'pt-BR'), ['pt-BR'])
  assert.deepEqual(preferredLanguages(null, 'ko-KR'), ['ko'])
  assert.deepEqual(preferredLanguages({}, 'unknown'), ['en-US'])
  assert.equal(networkLanguages([false, '']), undefined)
})

test('regional variants retain the selected sequence with one fallback per language', () => {
  assert.equal(
    networkLanguages(['fr-CA', 'fr-CH', 'es-419', 'en-GB-oxendict', 'en-US', 'fr']),
    'fr-CA,fr-CH,fr,es-419,es,en-GB-oxendict,en-US,en',
  )
  assert.equal(networkLanguages(['en', 'en-US', 'de']), 'en,en-US,de')
  assert.equal(networkLanguages(['zh-TW', 'zh-CN', 'ja'], true), 'zh-TW')
})

test('Arc uses selected languages ahead of effective preferences and excludes managed choices', () => {
  const read = (intl: unknown) => profilePreferences({ intl }, {}).changes.webLanguages
  assert.deepEqual(
    read({ selected_languages: 'fr,en-GB', accept_languages: 'pt,fr,en-GB', forced_languages: ['pt'] }),
    ['fr', 'en-GB'],
  )
  assert.deepEqual(read({ accept_languages: 'it-CH,en' }), ['it-CH', 'en'])
  assert.equal(read({ selected_languages: '', accept_languages: 'de' }), undefined)
  assert.equal(read({ forced_languages: ['de'], accept_languages: 'de' }), undefined)
  assert.equal(read({ selected_languages: 'q=de-CH,*' }), undefined)
  const data = createWorkspace()
  const profile = data.profiles[0]
  profile.webLanguages = ['de-CH', 'fr', 'en']
  assert.deepEqual(separateWorkspace(data, 'blank').profiles[0].webLanguages, profile.webLanguages)
  assert.deepEqual(separateWorkspace(data, 'incognito').profiles[0].webLanguages, ['de-CH'])
})
