import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import {
  pageZoom,
  removeZoom,
  setDefaultZoom,
  setPageZoom,
  zoomExceptions,
  zoomForPage,
  zoomLabel,
} from '../../src/shared/pageZoom'
import { createWorkspace } from '../../src/shared/workspace'
import { readZoomMode, zoomSettings, requestedZoom, displayedZoom } from '../../src/shared/extensionZoom'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'

test('page magnification follows all desktop Chromium levels in both directions, including exact thirds', () => {
  const levels = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
  let level = levels[0]
  for (const target of levels.slice(1)) {
    level = pageZoom(level, 1)
    assert.equal(level, target)
    assert.equal(pageZoom(level, 0), 1)
  }
  assert.equal(pageZoom(level, 1), 5)
  for (const target of levels.slice(0, -1).reverse()) {
    level = pageZoom(level, -1)
    assert.equal(level, target)
  }
  assert.equal(pageZoom(level, -1), 0.25)
  assert.deepEqual(
    levels.map(zoomLabel),
    '25% 33% 50% 67% 75% 80% 90% 100% 110% 125% 150% 175% 200% 250% 300% 400% 500%'.split(' '),
  )
  assert.equal(pageZoom(1.10000023, 1), 1.25)
  assert.equal(pageZoom(0.9999992, 1), 1.1)
})

test('host magnification is separate from permissions, subdomains, other Profiles and local files', () => {
  const profile = createWorkspace().profiles[0]
  profile.sites = {
    'https://letters.example': { zoom: 1.1, muted: true },
    'http://letters.example:8080': { zoom: 1.1 },
    'https://www.letters.example': { permissions: { notifications: 'deny' } },
  }
  const updated = produce(profile, (p) => {
    setDefaultZoom(p, 0.9)
    setPageZoom(p, new URL('http://letters.example:9000'), 1.25)
  })
  assert.equal(zoomForPage(updated, { url: 'https://letters.example/x', zoom: 3 }), 1.25)
  assert.equal(zoomForPage(updated, { url: 'http://letters.example:8000' }), 1.25)
  assert.equal(zoomForPage(updated, { url: 'https://www.letters.example/' }), 0.9)
  assert.equal(zoomForPage(updated, { url: 'arc-file://local/doc', zoom: 1.5 }), 1.5)
  assert.equal(zoomForPage(profile, { url: 'https://letters.example/' }), 1.1)
  assert.deepEqual(zoomExceptions(updated), [{ host: 'letters.example', factor: 1.25 }])
  const removed = produce(updated, (p) => removeZoom(p, 'letters.example'))
  assert.deepEqual(removed.sites, {
    'https://letters.example': { muted: true },
    'https://www.letters.example': { permissions: { notifications: 'deny' } },
  })
  assert.deepEqual(zoomExceptions(removed), [])
  assert.equal(zoomForPage(removed, { url: 'https://letters.example/', zoom: 1.25 }), 0.9)
})

test('imported defaults retain exact factors and become real steps including the zoom reset', () => {
  const prefs = profilePreferences(
    {
      partition: {
        default_zoom_level: { a: 1 },
        per_host_zoom_levels: {
          a: {
            'docs.example': { zoom_level: Math.log(2 / 3) / Math.log(1.2) },
          },
        },
      },
    },
    {},
  )
  assert.equal(prefs.changes.defaultZoom, 1.2)
  assert.equal(prefs.changes.sites?.['https://docs.example'].zoom, 2 / 3)
  assert.equal(pageZoom(1.25, -1, 1.2), 1.2)
  assert.equal(pageZoom(1.1, 1, 1.2), 1.2)
  assert.equal(pageZoom(2, 0, 1.2), 1.2)
  for (const raw of [null, 999, '1.0', { a: 1, b: -1 }, { b: '1' }]) {
    const { changes } = profilePreferences({ partition: { default_zoom_level: raw } }, {})
    assert.equal(changes.defaultZoom, undefined)
  }
  const { changes } = profilePreferences({ partition: { default_zoom_level: 0 } }, {})
  assert.equal(changes.defaultZoom, 1)
})

test('a visual Boost overlays site zoom without erasing a manual setting or crossing Profiles', () => {
  const profile = createWorkspace().profiles[0]
  const www = new URL('https://www.story.example/')
  const site = new URL('https://story.example/')
  const b: import('../../src/shared/types').Boost = {
    id: 'design',
    profileId: profile.id,
    host: site.hostname,
    enabled: true,
    name: 'Type',
    size: 150,
    case: 'uppercase',
    hidden: [],
    css: '',
    js: '',
    jsEnabled: false,
    font: '',
    hue: 0,
    saturation: 100,
    brightness: 100,
    contrast: 100,
    invert: false,
  }
  setPageZoom(profile, site, 1.1)
  setPageZoom(profile, www, 1.25)
  const level = (url: URL) => zoomForPage(profile, { url: url.href }, b)
  assert.equal(level(site), 1.5)
  assert.equal(level(www), 1.5)
  assert.equal(level(new URL('https://other.example/')), 1)
  assert.equal(zoomForPage(profile, { url: site.href }, { ...b, profileId: 'other' }), 1.1)
  assert.deepEqual(zoomExceptions(profile, [b]), [
    { host: site.hostname, factor: 1.5 },
    { host: www.hostname, factor: 1.5 },
  ])
  assert.equal(zoomForPage(profile, { url: site.href }), 1.1)
  setPageZoom(profile, site, 1.75, b)
  assert.equal(level(site), 1.75)
  assert.equal(level(www), 1.5)
  removeZoom(profile, www.hostname, b)
  assert.equal(level(www), 1)
  assert.deepEqual(zoomExceptions(profile, [b]), [{ host: site.hostname, factor: 1.75 }])
  removeZoom(profile, site.hostname, b)
  assert.equal(level(site), 1)
  assert.deepEqual(zoomExceptions(profile, [b]), [])
  delete b.zoomOverrides
  assert.equal(level(site), 1.5)
  b.size = 100
  assert.equal(level(site), 1)
})

test('extension zoom modes distinguish the requested, displayed and stored site levels', () => {
  const profile = createWorkspace().profiles[0]
  setDefaultZoom(profile, 0.9)
  const url = new URL('https://garden.test/archive')
  setPageZoom(profile, url, 1.25)
  const page = { id: 'article', url: url.href, title: 'Garden' }
  const before = JSON.stringify(profile)
  for (const [settings, mode, requested, visible] of [
    [{}, 'default', 1.25, 1.25],
    [{ scope: 'per-origin' }, 'default', 1.25, 1.25],
    [{ scope: 'per-tab' }, 'isolated', 1.75, 1.75],
    [{ mode: 'automatic', scope: 'per-tab' }, 'isolated', 1.75, 1.75],
    [{ mode: 'manual' }, 'manual', 1.75, 0.9],
    [{ mode: 'disabled' }, 'disabled', 0.9, 0.9],
  ] as const) {
    assert.equal(readZoomMode(settings), mode)
    const local = mode === 'default' ? undefined : { mode, owner: 'notebook', factor: 1.75 }
    const factor = requestedZoom(local, profile, page)
    assert.equal(factor, requested)
    assert.equal(displayedZoom(local, factor, 0.9), visible)
    const result = zoomSettings(0.9, local)
    assert.equal(result.defaultZoomFactor, 0.9)
    assert.equal(result.scope, local ? 'per-tab' : 'per-origin')
    assert.equal(readZoomMode(result), mode)
    assert.equal(JSON.stringify(profile), before)
  }
  for (const value of [
    false,
    null,
    [],
    1,
    'manual',
    { mode: 'off' },
    { scope: 'all' },
    { mode: 'manual', scope: 'per-origin' },
    { mode: 'disabled', scope: 'per-origin' },
  ])
    assert.throws(() => readZoomMode(value))
})

test('Switch reads the main Chromium zoom partition and ignores app-specific and obsolete overrides', () => {
  const existing = {
    default_zoom_level: 3,
    per_host_zoom_levels: { 'shared.example': 2, 'old.example': 2 },
  }
  const main = {
    'shared.example': { zoom_level: 0 },
    'exact.example': { zoom_level: Math.log(1.25) / Math.log(1.2) },
    'same.example': { zoom_level: 1 },
  }
  const app = { 'shared.example': -1, 'app.example': 2 }
  for (const partitions of [
    { x: main, x4142: app },
    { x4142: app, x: main },
  ]) {
    const { changes } = profilePreferences(
      {
        profile: existing,
        partition: { default_zoom_level: { x4142: 2, x: 1 }, per_host_zoom_levels: partitions },
      },
      {},
    )
    assert.equal(changes.defaultZoom, 1.2)
    assert.deepEqual(changes.sites, {
      'https://shared.example': { zoom: 1 },
      'http://shared.example': { zoom: 1 },
      'https://exact.example': { zoom: 1.25 },
      'http://exact.example': { zoom: 1.25 },
    })
  }
  for (const partition of [
    { default_zoom_level: { x4142: 2 }, per_host_zoom_levels: { x4142: app } },
    { default_zoom_level: { x: 'bad', x4142: 1 }, per_host_zoom_levels: { x: {}, x4142: app } },
    { default_zoom_level: {}, per_host_zoom_levels: {} },
    { per_host_zoom_levels: { x: main } },
  ]) {
    const { changes } = profilePreferences({ profile: existing, partition }, {})
    assert.equal(changes.defaultZoom, undefined)
    assert.equal(changes.sites?.['https://old.example'], undefined)
    assert.equal(changes.sites?.['https://app.example'], undefined)
  }
  const { changes } = profilePreferences({ profile: existing }, {})
  assert.equal(changes.defaultZoom, 1.2 ** 3)
  assert.equal(changes.sites?.['https://old.example'].zoom, 1.2 ** 2)
})
