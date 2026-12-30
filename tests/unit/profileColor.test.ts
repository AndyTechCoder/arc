import test from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import {
  hueColor,
  seedHue,
  profileColorIndex,
  profileColors,
  profilePalette,
} from '../../src/shared/profileColor'

// Clean Chromium 156.0.8078.159 Preferences, Local State and theme button CSS.
// Each row has portrait fill and stroke, followed by top, bottom left and bottom right.
const reference: [string, number, number, string, string][] = [
  ['Default color', 0, 0, 'd3e3fd 0952c8 d3e3fd 0b57d0 c7c7c7', '1f2020 c7c7c7 0842a0 a8c7fa 757575'],
  [
    'Grey default color',
    0,
    0,
    'e3e3e3 646464 e3e3e3 0b57d0 c7c7c7',
    '1f2020 c7c7c7 474747 a8c7fa 757575',
  ],
  ['Blue', -7558172, 1, 'dae2f9 1e45b6 d6e3ff 3a5e98 aac7ff', '172030 bec6dc 1f467e aac7ff 6e778a'],
  ['Cool grey', -7558172, 2, 'e0e2ec 4e567f d6e3ff 525f77 bac7e3', '1c2027 c4c6d0 3b475e bac7e3 74777f'],
  ['Grey', -7829368, 2, 'dbe4e6 506c72 d4e6e9 516164 b8cacd', '182123 bfc8ca 39494c b8cacd 6f797a'],
  ['Aqua', -14244198, 1, 'cce8e3 387d71 91f4e7 006a62 74d7cb', '092421 b1ccc7 005049 74d7cb 627c78'],
  ['Green', -16711936, 1, 'd7e8cd 527d39 bbf1a9 3b6930 a0d490', '162312 bbcbb2 23501b a0d490 6c7b65'],
  ['Viridian', -7882111, 2, 'dee5d8 5e724c dae6d3 566253 becab8', '1b211a c2c9bd 3f4a3c becab8 72796f'],
  ['Citron', -336013, 1, 'eee2bc 887023 fce27c 6f5d00 dec663', '251f07 d2c6a1 544600 dec663 807757'],
  ['Orange', -32768, 1, 'ffdcc7 c74b00 ffdcc7 8e4e1c ffb787', '2f1b0c e5bfa8 713704 ffb787 90715d'],
  ['Apricot', -205879, 2, 'f4ded3 a05028 fbdccc 705a4d dec1b1', '281d16 d7c2b8 574236 dec1b1 85746b'],
  ['Rose', -806210, 1, 'ffd9df d90022 ffd9df 924759 ffb1c0', '30191e e4bdc3 753041 ffb1c0 906e74'],
  ['Pink', -806210, 2, 'f3dde0 9a3744 fadbdf 70585c ddbfc3', '281c1f d6c2c4 574145 ddbfc3 847375'],
  ['Fuchsia', -65281, 1, 'f7daef ad2587 ffd7f5 834a7d f6b0ea', '2b1a28 dabfd2 693364 f6b0ea 877082'],
  ['Violet', -1714692, 1, 'eadef7 682aac ebdcff 6a5294 d4bbff', '231c2f cdc2db 513a7a d4bbff 7c7389'],
]

const read = (theme: Record<string, unknown>, cache?: Record<string, unknown>) =>
  profilePreferences({ browser: { theme } }, {}, { cache }).changes.profileColor

test('Profile themes match all light and dark Customize Profile swatches and portraits', () => {
  assert.equal(profileColors.length, reference.length)
  for (const [index, [name, seed, variant, light, dark]] of reference.entries()) {
    const expected = profileColors[index]
    assert.equal(expected.name, name)
    assert.equal(profileColorIndex(expected.color), index)
    const current =
      index === 1 ? { is_grayscale2: true } : { user_color2: seed, color_variant2: variant }
    const earlier = index === 1 ? { is_grayscale: true } : { user_color: seed, color_variant: variant }
    assert.deepEqual(read(current), expected.color, name)
    assert.deepEqual(read(earlier), expected.color, name)
    for (const [mode, values] of [
      [false, light],
      [true, dark],
    ] as const) {
      const [fill, stroke, top, left, right] = values.split(' ').map((v) => '#' + v)
      assert.deepEqual(profilePalette(expected.color, mode), { fill, stroke, top, left, right }, name)
      if (!variant) continue
      const cache = {
        profile_color_seed: seed,
        default_avatar_fill_color: Number.parseInt(fill.slice(1), 16) - 0x1000000,
        default_avatar_stroke_color: Number.parseInt(stroke.slice(1), 16) - 0x1000000,
      }
      assert.deepEqual(read({}, cache), expected.color, name)
      assert.equal(read({ user_color2: 0 }, cache), 'default', name)
      assert.equal(read({}, { ...cache, default_avatar_stroke_color: -1 }), undefined, name)
    }
  }
})

test('the color reader uses one generation of preferences and refuses invalid or partial colors', () => {
  const old = { user_color: -806210, color_variant: 2 }
  assert.deepEqual(read({ ...old, user_color2: -7558172 }), { seed: 0x8cabe4, variant: 1 })
  assert.deepEqual(read({ ...old, user_color2: 0, is_grayscale2: true }), 'gray')
  assert.deepEqual(read({ user_color2: -1, color_variant2: 4 }), { seed: 0xffffff, variant: 4 })
  assert.deepEqual(read({ user_color2: -0x1000000, color_variant2: 3 }), { seed: 0, variant: 3 })
  assert.equal(read({ color_variant2: 1 }, { profile_color_seed: -806210 }), undefined)
  for (const user_color2 of ['-1', null, 0xffffffff, 0x1000000, -0x1000001, -3.2, true, Number.NaN])
    assert.equal(read({ ...old, user_color2 }), undefined)
  for (const color_variant2 of ['1', null, 9, -2, 1.4, false])
    assert.equal(read({ ...old, user_color2: -777777, color_variant2 }), undefined)
})

test('Custom color maps each slider position to an opaque seed and back', () => {
  assert.deepEqual(hueColor(0), { seed: 0xff0000, variant: 1 })
  assert.equal(hueColor(1).seed, 0xff0400)
  assert.equal(hueColor(120).seed, 0x00ff00)
  assert.equal(hueColor(240).seed, 0x0000ff)
  assert.equal(hueColor(359).seed, 0xff0004)
  for (let i = 0; i < 360; i++) assert.equal(seedHue(hueColor(i)), i)
})
