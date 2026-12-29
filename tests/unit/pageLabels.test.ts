import test from 'node:test'
import assert from 'node:assert/strict'
import catalogue from '../../assets/page-menu/labels.json'
import { printableSelection, selectedWebAddress } from '../../src/main/menuSelection'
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
  assert.equal(pageLabels('ja').text('Go to $1', 'arc.net'), 'arc.net に移動')
  assert.equal(pageLabels('fr').text('Go to $1', 'a.test/?x&y'), 'Accéder à a.test/?x&&y')
})

test('page menu catalogue has complete labels and placeholders in every locale', () => {
  const { locales, labels } = catalogue
  assert.equal(new Set(locales).size, 54)
  assert.equal(Object.keys(labels).length, 54)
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

test('page selections leave room for an ellipsis without splitting words or individual glyphs', () => {
  const title = 'select the entire line in this example'
  assert.equal(printableSelection('one   \n\t' + ' '.repeat(60) + 'two'), 'one two')
  assert.equal(printableSelection('a'.repeat(50)), 'a'.repeat(50))
  assert.equal(printableSelection('a'.repeat(51)), 'a'.repeat(49) + '…')
  assert.equal(printableSelection(title + ' incomprehensible'), title + '…')
  const long = 'a'.repeat(48)
  assert.equal(printableSelection(long + '👩🏼‍🚀 the rest'), long + '…')
  assert.equal(printableSelection(long + 'e\u0301more letters'), long + '…')
})

test('only an unambiguous single web address is eligible for Go to', () => {
  assert.equal(selectedWebAddress('arc.net/download'), 'https://arc.net/download')
  assert.equal(selectedWebAddress('docs:9010'), 'http://docs:9010/')
  assert.equal(selectedWebAddress('https://café.fr/?a=b&x=y#t'), 'https://xn--caf-dma.fr/?a=b&x=y#t')
  for (const text of [
    '',
    'example',
    'a search',
    'https://example.net twice',
    'a@example.net',
    'https://user@example.com',
    'https://host.test/\u202edoc',
    'https://site.test\\other',
    'chrome://settings',
    'arc://downloads',
    'view-source:https://arc.net/',
    'file:///tmp/one',
    'javascript:void(0)',
    '//example.net/',
    'arc.net/' + 'a'.repeat(8192),
  ])
    assert.equal(selectedWebAddress(text), undefined, text.slice(0, 40))
})
