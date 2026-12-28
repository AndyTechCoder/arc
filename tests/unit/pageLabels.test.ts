import test from 'node:test'
import assert from 'node:assert/strict'
import catalogue from '../../assets/page-menu/labels.json'
import { pageLabels, pageMenuLocale, type PageCaption } from '../../src/main/pageLabels'

test('Mac page menus choose the matching Chromium region and script', () => {
  for (const [locale, expected] of Object.entries({
    pt: 'pt-BR',
    pt_PT: 'pt-PT',
    'pt-AO': 'pt-PT',
    es: 'es',
    'es-ES': 'es',
    'es-MX': 'es-419',
    'es-419': 'es-419',
    zh: 'zh-CN',
    zh_Hant: 'zh-TW',
    'zh-Hans-HK': 'zh-CN',
    'zh-HK': 'zh-TW',
    'iw-IL': 'he',
    'no-NO': 'nb',
    'en-GB': 'en-GB',
    'en-US': 'en',
    '': 'en',
    'not_a_locale!': 'en',
    xx: 'en',
  }))
    assert.equal(pageMenuLocale(locale), expected, locale)
  assert.equal(pageLabels('ja').text('Open Link in New Tab'), '新しいタブで開く')
  assert.equal(pageLabels('es-ES').text('Open Link in New Tab'), 'Abrir enlace en una pestaña nueva')
  assert.equal(pageLabels('es-AR').text('Open Link in New Tab'), 'Abrir vínculo en una pestaña nueva')
  assert.equal(pageLabels('zh-CN').text("Look up '$1'", '词语'), '查找“词语”')
  assert.equal(pageLabels('de-AT').language('fr'), 'Französisch')
})

test('localized searches substitute the provider and selection once in the right order', () => {
  const format = 'Search $1 for "$2"'
  assert.equal(pageLabels('ru').text(format, 'A&B', '$1 & $2'), 'Найти "$1 && $2" в A&&B')
  assert.equal(pageLabels('ja').text(format, 'Google', 'A$&B'), 'Google で「A$&&B」を検索')
  assert.equal(pageLabels('en-US').text(format, 'A&B', 'Hello'), 'Search A&&B for "Hello"')
  assert.equal(pageLabels('ru').text('Search $1 for Image', 'Google'), 'Найти картинку (Google)')
})

test('page menu catalogue has complete labels and placeholders in every locale', () => {
  const { locales, labels } = catalogue
  assert.equal(new Set(locales).size, 54)
  assert.equal(Object.keys(labels).length, 49)
  for (const key of Object.keys(labels) as PageCaption[]) {
    assert.equal(labels[key].length, locales.length)
    for (const [i, locale] of locales.entries()) {
      assert.equal(pageMenuLocale(locale), locale)
      assert.ok(labels[key][i].trim())
      assert.deepEqual(labels[key][i].match(/\$\d/g)?.sort(), key.match(/\$\d/g)?.sort())
      assert.doesNotMatch(pageLabels(locale).text(key, 'site', 'example'), /\$\d|<ph\b|[\r\n\t]/)
    }
  }
})
