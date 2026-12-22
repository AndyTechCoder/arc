import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { activeSites, activeSiteRule, alwaysActive, maxActiveSites } from '../../src/shared/activeSites'
import { keepAlive, pagesToSleep } from '../../src/shared/pageRetention'
import { createWorkspace, HOUR, newProfile, openTab, pageFor } from '../../src/shared/workspace'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'

test('active sites match web hosts by label, with optional scheme, port, path, exact host and query', () => {
  const rules = activeSites([
    'Example.ORG',
    'https://.work.test:443/desk',
    '127.0.0.1:8800',
    '[::1]:4000',
    '[*.]bücher.example',
    'https://files.test/view?doc=lab*&kind=notes',
  ])
  assert.deepEqual(rules.slice(0, 5), [
    'example.org',
    'https://.work.test:443/desk',
    '127.0.0.1:8800',
    '[::1]:4000',
    'xn--bcher-kva.example',
  ])
  for (const url of [
    'http://example.org',
    'https://m.exAmple.org:4040/a',
    'https://work.test/desk/one',
    'http://[::1]:4000/test',
    'http://127.0.0.1:8800/a',
    'http://de.bücher.example/read',
    'https://files.test/view?kind=notes&doc=lab777&more=1',
  ])
    assert.equal(alwaysActive(new URL(url), rules), true, url)
  for (const url of [
    'https://example.org.se',
    'https://notexample.org',
    'https://foo.test/?x=example.org',
    'https://work.test:8443/desk',
    'http://work.test:443/desk',
    'https://app.work.test/desk',
    'https://work.test/Desk',
    'https://work.test/desk/../logs',
    'http://127.0.0.1',
    'http://[::1]:4010',
    'https://files.test/view?doc=lab123',
    'https://files.test/view?kind=notes&doc=lab7&doc=private',
  ])
    assert.equal(alwaysActive(new URL(url), rules), false, url)
  assert.ok(keepAlive('https://anything.example/', ['https://*']))
  assert.ok(!keepAlive('http://anything.example/', ['https://*']))
  assert.ok(!keepAlive('arc://settings/', ['*']))
})

test('the list has bounded, canonical entries without schemes that cannot apply to a web tab', () => {
  const invalid = [
    '',
    null,
    [],
    {},
    '.',
    '://',
    'file:///tmp/foo',
    'arc://settings',
    'https://info@host.test',
    'a*bc.example',
    'localhost:0',
    'bad..name',
    'http://host:99999',
    'a b',
    'abc\u202e.test',
    'foo.example/#x',
    'foo.test/' + 'A'.repeat(10240),
  ]
  for (const raw of invalid)
    assert.equal(activeSiteRule(raw), undefined, JSON.stringify(raw).slice(0, 50))
  assert.deepEqual(activeSites([...invalid, ' example.test/ ', '*.Example.Test', 'EXAMPLE.TEST.']), [
    'example.test',
  ])
  assert.equal(
    activeSites(Array.from({ length: maxActiveSites + 2 }, (_, i) => 'site' + i + '.test')).length,
    maxActiveSites,
  )
})

test('second Profiles and other sites in the same split still sleep on their own schedules', () => {
  const d = createWorkspace()
  const profile = newProfile('Other')
  d.profiles.push(profile)
  d.spaces[1].profileId = profile.id
  d.profiles[0].activeSites = ['example.test']
  const tabs = d.spaces.map((area) =>
    openTab(d, 'https://mail.example.test/room', { zone: 'today', spaceId: area.id }),
  )
  const pane = pageFor('https://other.test/')
  tabs[0].pages.push({ ...pane, id: 'other-pane' })
  const awake = Object.fromEntries(
    tabs.flatMap((tab, i) => {
      tab.lastActive = 0
      return tab.pages.map((p) => [p.id, { lastUsed: 0, profileId: d.spaces[i].profileId }])
    }),
  )
  const sleeping = (power = false) => pagesToSleep(d, awake, new Set(), HOUR, power)
  assert.deepEqual(sleeping(), ['other-pane', tabs[1].pages[0].id])
  assert.deepEqual(sleeping(true), sleeping())
  delete d.profiles[0].activeSites
  assert.ok(sleeping().includes(tabs[0].pages[0].id))
})

test('Profile import accepts the current exception dictionary or the old list and omits policy', () => {
  const read = (tab_discarding: object) =>
    profilePreferences({ performance_tuning: { tab_discarding } }, {}).changes.activeSites
  const old = { exceptions: ['blog.test'], exceptions_managed: ['policy.test'] }
  assert.deepEqual(read(old), ['blog.test'])
  assert.equal(read({ ...old, exceptions_with_time: {} }), undefined)
  assert.deepEqual(
    read({
      ...old,
      exceptions_with_time: { 'mail.test': '133', 'file:///x': '134', '.dev.test': '135' },
    }),
    ['mail.test', '.dev.test'],
  )
})
