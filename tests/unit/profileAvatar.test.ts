import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { avatarLabels, builtInAvatar, defaultAvatar } from '../../src/shared/profileAvatar'

const resource = (index: number) => 'chrome://theme/IDR_PROFILE_AVATAR_' + index

test('built-in Chromium Profile choices preserve their index, label and local asset', () => {
  assert.equal(avatarLabels.length, 56)
  assert.equal(avatarLabels[defaultAvatar], 'Default avatar')
  assert.equal(avatarLabels[31], 'Fox')
  for (const [index, name] of avatarLabels.entries()) {
    const data = readFileSync('assets/webui/avatars/' + index + '.png')
    assert.equal(data.subarray(1, 4).toString(), 'PNG', name)
    assert.ok(data.readUInt32BE(16) >= 72, name)
    assert.equal(
      profilePreferences({ profile: { avatar_index: index } }, {}).changes.avatarIndex,
      index,
      name,
    )
    const cache = { avatar_icon: resource(index) }
    assert.equal(profilePreferences({}, {}, { cache }).changes.avatarIndex, index, name)
  }
})

test('Profile avatars use the Arc emoji first, then the explicit index, then the matching built-in reference', () => {
  const profile = { avatar_index: 31 }
  const cache = { avatar_icon: resource(12) }
  const emoji = profilePreferences({ profile }, {}, { icon: '🌼', cache })
  assert.equal(emoji.changes.icon, '🌼')
  assert.equal(emoji.changes.avatarIndex, undefined)
  const explicit = profilePreferences({ profile }, {}, { cache })
  assert.equal(explicit.changes.avatarIndex, 31)
  assert.equal(explicit.count, profilePreferences({}, {}).count + 1)
  assert.equal(
    profilePreferences({}, {}, { cache: { avatar_icon: 'arc://theme/IDR_PROFILE_AVATAR_0' } }).changes
      .avatarIndex,
    0,
  )
  for (const value of [-1, 56, 1.2, NaN, null, '31', false, {}, [12]]) {
    assert.equal(builtInAvatar(value), false)
    const p = profilePreferences({ profile: { avatar_index: value } }, {}, { cache })
    assert.equal(p.changes.avatarIndex, undefined)
  }
})

test('the Profile review excludes account pictures, unrecognized URLs and paths', () => {
  for (const avatar_icon of [
    'file:///tmp/31.png',
    'https://example.test/fox.png',
    'data:image/png;base64,abc',
    resource(31) + '?with=query',
    resource(31) + '@2x',
    resource(31) + '/',
    resource(31) + '\n',
    resource(0) + '5',
    resource(-1),
    resource(56),
    resource(333),
    31,
    true,
    [resource(31)],
  ]) {
    const { changes } = profilePreferences({}, {}, { cache: { avatar_icon } })
    assert.equal(changes.avatarIndex, undefined)
  }
  const account = 'https://example.test/private-picture'
  const cache = { avatar_icon: resource(44), gaia_picture_file_name: account }
  for (const [profile, entry] of [
    [{ using_gaia_avatar: true, avatar_index: 52 }, cache],
    [{}, { ...cache, is_using_gaia_picture: true }],
    [{}, { ...cache, use_gaia_picture: true }],
  ] as const) {
    const prefs = profilePreferences({ profile }, {}, { cache: entry })
    assert.equal(prefs.changes.avatarIndex, undefined)
    assert.equal(JSON.stringify(prefs).includes(account), false)
  }
})

test('the generated default portrait uses only pairs of opaque Mac SkColors', () => {
  const avatar = (fill: unknown, stroke: unknown) =>
    profilePreferences(
      { profile: { avatar_index: 26 } },
      {},
      { cache: { default_avatar_fill_color: fill, default_avatar_stroke_color: stroke } },
    ).changes
  assert.deepEqual(avatar(-2890755, -16166200).avatarColors, { fill: '#d3e3fd', stroke: '#0952c8' })
  assert.deepEqual(avatar(-0x1000000, -1).avatarColors, { fill: '#000000', stroke: '#ffffff' })
  for (const bad of [0, -0x1000001, '-1', -3.1, null, undefined, Number.NaN, true, 'red']) {
    assert.equal(avatar(bad, -1).avatarColors, undefined)
    assert.equal(avatar(-1, bad).avatarColors, undefined)
  }
})
