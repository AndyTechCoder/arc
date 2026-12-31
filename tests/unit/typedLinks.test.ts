import assert from 'node:assert/strict'
import test from 'node:test'
import { appAddress, appLink, typedApplication } from '../../src/shared/appLinks'
import { typedLink } from '../../src/shared/typedLink'
import { matches, resultKey } from '../../src/shared/ranking'
import { suggestionText } from '../../src/shared/search'
import { asAddress, navigateTo } from '../../src/shared/urls'
import { createWorkspace } from '../../src/shared/workspace'

test('A typed app address is never a search, a host with a port or a remembered result', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  for (const input of [
    'mailto:local@example.test?subject=private',
    'tel:1234',
    'spotify:track:sample',
    'todoist://',
    'unrecognized://open?item=12',
    'unrecognized:item',
    'custom+notes:/entry/1234',
    'calendar:private?day=1',
    'x-example:launch#test',
    'NOTES:example',
    'app:local@localhost',
    'com.example.editor:read?file=sample',
    'web+local:private',
    'webcal://example.test/events',
    'ssh://fake@host.invalid',
    'mailto:user@example.test?attach=file:///tmp/note',
  ]) {
    assert.equal(suggestionText(input), false, input)
    assert.equal(navigateTo(input, profile), null, input)
    assert.equal(asAddress(input), null, input)
    const rows = matches({
      data,
      space: data.spaces[0],
      input,
      mode: 'new',
      history: [],
      suggestions: ['a stale suggestion'],
      recent: [],
      actionsOnly: false,
    })
    assert.deepEqual(
      rows.map((row) => row.kind),
      ['protocol'],
      input,
    )
    assert.equal(resultKey(rows[0]), '')
    assert.doesNotMatch(JSON.stringify(rows), /private|fake|user@|localhost|attach|1234/)
  }
})
test('localhost names and single-label devices with a port preserve paths and explicit schemes', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  for (const [input, expected] of [
    ['LOCALHOST', 'http://localhost/'],
    ['127.0.0.1.:9090/API', 'http://127.0.0.1:9090/API'],
    ['LocalHost/Admin', 'http://localhost/Admin'],
    ['LOCALHOST./Admin?Page=One#Here', 'http://localhost./Admin?Page=One#Here'],
    ['bücher。LocalHost:443/Über', 'http://xn--bcher-kva.localhost:443/%C3%9Cber'],
    ['ｌｏｃａｌｈｏｓｔ｡', 'http://localhost./'],
    ['demo_app.LOCALHOST.:8080/Api', 'http://demo_app.localhost.:8080/Api'],
    ['https://Demo.LocalHost.:80/Path', 'https://demo.localhost.:80/Path'],
    ['LOCALHOST.example/Path', 'https://localhost.example/Path'],
    ['studio.LAN:80/Room', 'http://studio.lan/Room'],
    ['coffee.lan:4500/admin', 'http://coffee.lan:4500/admin'],
    ['foo.Local', 'http://foo.local/'],
    ['bücher。LOCAL.:443/Über', 'http://xn--bcher-kva.local.:443/%C3%9Cber'],
    ['https://foo.local/Room', 'https://foo.local/Room'],
    ['printer.local.example:8090', 'https://printer.local.example:8090/'],
    ['printer.lan', 'https://printer.lan/'],
    ['myconsole.notlocal', 'https://myconsole.notlocal/'],
    ['demo.notlocalhost./Path', 'https://demo.notlocalhost./Path'],
    ['openwrt:8080', 'http://openwrt:8080/'],
    ['nas:5000/admin?view=local#info', 'http://nas:5000/admin?view=local#info'],
    ['https://openwrt:8080', 'https://openwrt:8080/'],
    ['nas2:65535/Folder One', 'http://nas2:65535/Folder%20One'],
    ['bücher:8000/Über', 'http://xn--bcher-kva:8000/%C3%9Cber'],
    ['[::1]:5000/admin', 'http://[::1]:5000/admin'],
  ]) {
    assert.equal(navigateTo(input, profile), expected)
    assert.equal(suggestionText(input), false)
    const [row] = matches({
      data,
      space: data.spaces[0],
      input,
      mode: 'new',
      history: [],
      suggestions: [],
      recent: [],
      actionsOnly: false,
    })
    assert.equal(row.kind, 'address')
    if (row.kind === 'address') assert.equal(row.url, expected)
  }
  for (const time of ['1:20', '9:05', '11:30', '19:45', '12:00', '0:00', 'openwrt']) {
    assert.equal(asAddress(time), null)
    assert.equal(new URL(navigateTo(time, profile)!).searchParams.get('q'), time)
  }
})

test('an out-of-range device port never searches for a local path or invokes an app', () => {
  const profile = createWorkspace().profiles[0]
  for (const value of [
    'openwrt:65536/admin',
    'LOCALHOST.:99999/Private',
    'bücher。localhost.:77777/Private',
    'nas:123456/private?view=7',
    'nas.local:00070000/',
    'bücher:70000/book',
    '[::1]:65536/',
    '[::ffff:127.0.0.1]:65536/private',
    '127.0.0.1:77777/stats',
  ]) {
    assert.equal(asAddress(value), null)
    assert.equal(suggestionText(value), false)
    assert.equal(navigateTo(value, profile), null)
    assert.equal(typedLink(profile, 'browser', value)?.type, 'unsupported')
  }
  assert.equal(typedLink(profile, 'browser', 'tel:123456789')?.type, 'native')
})

test('Bare host ports and search-engine operators keep their meaning', () => {
  const profile = createWorkspace().profiles[0]
  assert.equal(navigateTo('localhost:3000', profile), 'http://localhost:3000/')
  assert.equal(navigateTo('example.org:8080/path', profile), 'https://example.org:8080/path')
  assert.equal(navigateTo('printer:631/jobs', profile), 'http://printer:631/jobs')
  for (const query of [
    'site:example.org',
    'filetype:pdf local',
    'before:2026-04-04',
    'time: 7pm',
    'intitle:sample',
    'after:2020-12-01',
    'inurl:search',
    'lang:fr',
  ]) {
    assert.equal(new URL(navigateTo(query, profile)!).searchParams.get('q'), query)
  }
})

test('Only explicit recognized actions can reach a desktop application', () => {
  for (const link of [
    'mailto:local@example.test?body=local%20text',
    'tel:+12125551234',
    'sms:1234?body=synthetic',
    'facetime-audio:local@example.test',
    'spotify:playlist:12345',
    'musics://music.apple.com/artist/123',
    'todoist://',
    'todoist://today',
  ])
    assert.equal(typedApplication(link)?.href, link, link)
  assert.equal(appLink('todoist://'), undefined)
  for (const link of [
    'todoist://addtask?content=test',
    'todoist://evil.example',
    'https://site.test',
    'x-custom://action',
    'file:///tmp/test',
    'javascript:void(0)',
    'web+map:local',
    'mailto:test?attach=file:///tmp/note',
    'mailto:test?cc=a%0D%0ABCC:b',
    'tel:*12#',
    'sms:1234?body=test&attachment=/tmp/item',
    'spotify:execute:example',
    'itms://other.invalid/app',
    'ssh://user@localhost',
    'tel:1234\\56',
    'spotify:track:track%00',
    'mailto:local@example.test?body=bad\u202e',
  ])
    assert.equal(typedApplication(link), undefined, link)
  assert.equal(appAddress('site:example.org'), undefined)
})

test('A chosen web handler wins only in its own regular Profile', () => {
  const profile = createWorkspace().profiles[0]
  const origin = 'https://mail.example.test'
  const text = 'mailto:local@example.test?subject=private'
  profile.sites[origin] = {
    handlers: [{ scheme: 'mailto', state: 'default', url: origin + '/compose?d=%s' }],
  }
  assert.deepEqual(typedLink(profile, 'browser', text), {
    type: 'web',
    target: 'mail.example.test',
    label: 'email',
    website: origin + '/compose?d=' + encodeURIComponent(text),
  })
  for (const mode of ['little', 'incognito'] as const)
    assert.equal(typedLink(profile, mode, text)?.type, 'native')
  assert.equal(
    typedLink(profile, 'browser', 'mailto:local@example.test?attach=file:///tmp/test')?.type,
    'unsupported',
  )
  assert.equal(typedLink(createWorkspace().profiles[0], 'browser', text)?.type, 'native')
  profile.blockProtocolHandlers = true
  assert.equal(typedLink(profile, 'browser', text)?.type, 'native')
})

test('bracketed IPv6 with dotted decimal endings uses the same address row as compressed IPv6', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  for (const [input, url] of [
    ['[::ffff:127.0.0.1]:8080/Private', 'http://[::ffff:7f00:1]:8080/Private'],
    ['[::192.0.2.1]', 'http://[::c000:201]/'],
    [
      '[2001:DB8::192.0.2.10]:443/Case?q=My Space#View',
      'http://[2001:db8::c000:20a]:443/Case?q=My%20Space#View',
    ],
    ['[::1]:8080', 'http://[::1]:8080/'],
    ['[0:0:0:0:0:FFFF:192.0.2.8]?index=1', 'http://[::ffff:c000:208]/?index=1'],
    ['https://[::ffff:192.0.2.5]/Test', 'https://[::ffff:c000:205]/Test'],
  ]) {
    assert.equal(suggestionText(input), false, input)
    assert.equal(asAddress(input), url, input)
    assert.equal(navigateTo(input, profile), url, input)
    for (const mode of ['new', 'location'] as const) {
      const [row] = matches({
        data,
        space: data.spaces[0],
        input,
        mode,
        history: [],
        suggestions: [],
        recent: [],
        actionsOnly: false,
      })
      assert.equal(row.kind, 'address', input)
      assert.equal(row.url, url, input)
    }
  }
  for (const input of [
    '[::ffff:300.1.1.1]',
    '[127.0.0.1]',
    '[::1@other.test]',
    '[2001::1::2]',
    '[::ffff:192.00.2.1]',
  ]) {
    assert.equal(asAddress(input), null, input)
  }
  for (const target of [
    '[::ffff:127.0.0.1]:70000/private',
    '[2001:DB8::192.0.2.10]:443/Case?q=My Space#View',
  ]) {
    for (let i = 1; i <= target.length; i++) {
      const prefix = target.slice(0, i)
      assert.equal(suggestionText(prefix), false, prefix)
    }
  }
  assert.equal(suggestionText('[CSS] nav'), true)
})

test('Only the empty browser document can be addressed directly under about', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  for (const input of ['about:blank', 'ABOUT:blank', ' about:BLANK ']) {
    assert.equal(asAddress(input), 'about:blank')
    assert.equal(navigateTo(input, profile), 'about:blank')
    assert.equal(suggestionText(input), false)
    const [row] = matches({
      data,
      space: data.spaces[0],
      input,
      mode: 'new',
      history: [],
      suggestions: [],
      recent: [],
      actionsOnly: false,
    })
    assert.equal(row.kind, 'address')
    if (row.kind === 'address') assert.equal(row.url, 'about:blank')
  }
  for (const input of [
    'about:blank#id',
    'about:blank?test',
    'about:blank/',
    'about:srcdoc',
    'about:config',
    'about:bl\tank',
    'about:blank:443',
  ]) {
    assert.equal(asAddress(input), null, input)
    assert.equal(navigateTo(input, profile), null, input)
    assert.equal(suggestionText(input), false, input)
  }
})
